"""Fields of The World (FTW) — Agricultural Field Boundary Fine-Tuning Pipeline.

Fine-tunes a lightweight U-Net / ResNet-encoder field boundary segmentation model
on real agricultural parcel datasets (Fields of The World — Kerner et al., 2024,
including the India smallholder split).

Supports Apple Silicon MPS, NVIDIA CUDA, and CPU.
Outputs trained weights to `IOTREX/ai-workers/weights/ftw_boundary_unet.pt`.

Dataset download (official FTW CLI):
    pip install ftw-tools
    ftw data download --countries india --out ./data/ftw_india

Usage:
    python training/train_ftw_boundary.py --data-dir ./data/ftw_india --epochs 15 --batch-size 8
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torch.utils.data import DataLoader, Dataset


class FieldBoundaryDataset(Dataset):
    """Loads paired satellite RGB chips (.png/.jpg) and binary field boundary masks."""

    def __init__(self, images_dir: Path, masks_dir: Path, img_size: int = 256) -> None:
        self.image_paths = sorted(
            [p for p in images_dir.glob("*") if p.suffix.lower() in {".png", ".jpg", ".jpeg"}]
        )
        self.masks_dir = masks_dir
        self.img_size = img_size

    def __len__(self) -> int:
        return len(self.image_paths)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        img_path = self.image_paths[idx]
        mask_path = self.masks_dir / f"{img_path.stem}.png"

        img = Image.open(img_path).convert("RGB").resize((self.img_size, self.img_size))
        mask = Image.open(mask_path).convert("L").resize((self.img_size, self.img_size), Image.NEAREST)

        img_t = torch.from_numpy(np.asarray(img, dtype=np.float32) / 255.0).permute(2, 0, 1)
        mask_t = torch.from_numpy((np.asarray(mask, dtype=np.float32) > 127).astype(np.float32)).unsqueeze(0)
        return img_t, mask_t


class ConvBlock(nn.Module):
    def __init__(self, in_ch: int, out_ch: int) -> None:
        super().__init__()
        self.block = nn.Sequential(
            nn.Conv2d(in_ch, out_ch, 3, padding=1, bias=False),
            nn.BatchNorm2d(out_ch),
            nn.ReLU(inplace=True),
            nn.Conv2d(out_ch, out_ch, 3, padding=1, bias=False),
            nn.BatchNorm2d(out_ch),
            nn.ReLU(inplace=True),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.block(x)


class CompactFieldUNet(nn.Module):
    """Lightweight U-Net designed for fast agricultural parcel & bund segmentation."""

    def __init__(self) -> None:
        super().__init__()
        self.enc1 = ConvBlock(3, 32)
        self.enc2 = ConvBlock(32, 64)
        self.enc3 = ConvBlock(64, 128)
        self.pool = nn.MaxPool2d(2)
        self.bottleneck = ConvBlock(128, 256)
        self.up3 = nn.ConvTranspose2d(256, 128, 2, stride=2)
        self.dec3 = ConvBlock(256, 128)
        self.up2 = nn.ConvTranspose2d(128, 64, 2, stride=2)
        self.dec2 = ConvBlock(128, 64)
        self.up1 = nn.ConvTranspose2d(64, 32, 2, stride=2)
        self.dec1 = ConvBlock(64, 32)
        self.head = nn.Conv2d(32, 1, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        e1 = self.enc1(x)
        e2 = self.enc2(self.pool(e1))
        e3 = self.enc3(self.pool(e2))
        b = self.bottleneck(self.pool(e3))
        d3 = self.dec3(torch.cat([self.up3(b), e3], dim=1))
        d2 = self.dec2(torch.cat([self.up2(d3), e2], dim=1))
        d1 = self.dec1(torch.cat([self.up1(d2), e1], dim=1))
        return self.head(d1)


def dice_bce_loss(logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
    bce = nn.functional.binary_cross_entropy_with_logits(logits, targets)
    probs = torch.sigmoid(logits)
    inter = (probs * targets).sum(dim=(2, 3))
    union = probs.sum(dim=(2, 3)) + targets.sum(dim=(2, 3)) + 1e-6
    dice = 1.0 - ((2.0 * inter + 1e-6) / union).mean()
    return 0.5 * bce + 0.5 * dice


def train(data_dir: Path, out_path: Path, epochs: int, batch_size: int, lr: float) -> None:
    device = (
        "cuda"
        if torch.cuda.is_available()
        else "mps"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available()
        else "cpu"
    )
    print(f"[FTW Trainer] Using device: {device}")

    dataset = FieldBoundaryDataset(data_dir / "images", data_dir / "masks")
    if len(dataset) == 0:
        raise RuntimeError(
            f"No training chips found in {data_dir}/images. Download FTW India split via: "
            "ftw data download --countries india --out ./data/ftw_india"
        )

    loader = DataLoader(dataset, batch_size=batch_size, shuffle=True, num_workers=0)
    model = CompactFieldUNet().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)

    for epoch in range(1, epochs + 1):
        model.train()
        total_loss = 0.0
        for imgs, masks in loader:
            imgs, masks = imgs.to(device), masks.to(device)
            optimizer.zero_grad()
            loss = dice_bce_loss(model(imgs), masks)
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item())
        print(f"Epoch {epoch}/{epochs} — Dice+BCE Loss: {total_loss / len(loader):.4f}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), out_path)
    print(f"[FTW Trainer] Saved fine-tuned weights to {out_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Fine-tune IOTREX field boundary model on FTW dataset")
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "weights" / "ftw_boundary_unet.pt",
    )
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--lr", type=float, default=3e-4)
    args = parser.parse_args()
    train(args.data_dir, args.out, args.epochs, args.batch_size, args.lr)
