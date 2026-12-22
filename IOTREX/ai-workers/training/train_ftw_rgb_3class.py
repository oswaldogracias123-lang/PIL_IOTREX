"""Fine-Tune 3-Class EfficientNet-B3 U-Net on Real FTW India + Zoom-17 RGB Pairs.

Classes:
  0 = Background (roads, buildings, trees, non-farm)
  1 = Field Interior (agricultural parcel)
  2 = Field Boundary (dirt bunds, dividing edges between adjacent plots)

Runs on Apple Silicon MPS / NVIDIA CUDA / CPU and exports:
  - weights/ftw_india_rgb_effb3.pt
  - weights/ftw_india_rgb_metrics.json
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import numpy as np
import segmentation_models_pytorch as smp
import torch
import torch.nn as nn
from PIL import Image
from torch.utils.data import DataLoader, Dataset

IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


class FTWIndiaRGBDataset(Dataset):
    def __init__(self, pairs: list[tuple[Path, Path]], augment: bool = False) -> None:
        self.pairs = pairs
        self.augment = augment

    def __len__(self) -> int:
        return len(self.pairs)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        img_path, mask_path = self.pairs[idx]
        img = np.asarray(Image.open(img_path).convert("RGB"), dtype=np.float32) / 255.0
        mask = np.asarray(Image.open(mask_path), dtype=np.int64)

        if self.augment:
            # 8x Dihedral augmentation (random 90-deg rotations + flips)
            k = random.randint(0, 3)
            if k > 0:
                img = np.rot90(img, k).copy()
                mask = np.rot90(mask, k).copy()
            if random.random() < 0.5:
                img = np.fliplr(img).copy()
                mask = np.fliplr(mask).copy()
            if random.random() < 0.5:
                img = np.flipud(img).copy()
                mask = np.flipud(mask).copy()
            # Mild brightness/contrast jitter
            alpha = random.uniform(0.88, 1.12)
            beta = random.uniform(-0.06, 0.06)
            img = np.clip(img * alpha + beta, 0.0, 1.0)

        img = (img - IMAGENET_MEAN) / IMAGENET_STD
        img_t = torch.from_numpy(img).permute(2, 0, 1).float()
        mask_t = torch.from_numpy(mask).long()
        return img_t, mask_t


def multiclass_dice_loss(logits: torch.Tensor, targets: torch.Tensor, num_classes: int = 3) -> torch.Tensor:
    valid = targets != 255
    if not valid.any():
        return logits.sum() * 0.0
    safe_targets = torch.where(valid, targets, torch.zeros_like(targets))
    probs = torch.softmax(logits, dim=1) * valid.unsqueeze(1).float()
    one_hot = nn.functional.one_hot(safe_targets, num_classes=num_classes).permute(0, 3, 1, 2).float()
    one_hot = one_hot * valid.unsqueeze(1).float()
    weights = torch.tensor([0.3, 1.0, 2.5], device=logits.device).view(1, 3, 1, 1)
    inter = (probs * one_hot * weights).sum(dim=(0, 2, 3))
    denom = ((probs + one_hot) * weights).sum(dim=(0, 2, 3)) + 1e-6
    return 1.0 - (2.0 * inter / denom).mean()


def compute_val_metrics(logits: torch.Tensor, targets: torch.Tensor) -> dict[str, float]:
    valid = targets != 255
    preds = torch.argmax(logits, dim=1)
    metrics: dict[str, float] = {}
    for cls_id, name in [(1, "interior_iou"), (2, "boundary_iou")]:
        p = (preds == cls_id) & valid
        t = (targets == cls_id) & valid
        inter = float((p & t).sum().item())
        union = float((p | t).sum().item())
        metrics[name] = inter / union if union > 0 else 0.0
    return metrics


def train(epochs: int, batch_size: int, lr: float) -> None:
    base = Path(__file__).resolve().parent.parent
    img_dir = base / "data" / "ftw_india" / "rgb_dataset" / "images"
    mask_dir = base / "data" / "ftw_india" / "rgb_dataset" / "masks"
    weights_dir = base / "weights"
    weights_dir.mkdir(parents=True, exist_ok=True)

    pairs = [
        (p, mask_dir / f"{p.stem}.png")
        for p in sorted(img_dir.glob("*.jpg"))
        if (mask_dir / f"{p.stem}.png").exists()
    ]
    if len(pairs) < 10:
        raise RuntimeError(f"Too few training pairs ({len(pairs)}). Run prepare_ftw_india_rgb.py first.")

    random.seed(42)
    random.shuffle(pairs)
    split = max(1, int(len(pairs) * 0.85))
    train_pairs, val_pairs = pairs[:split], pairs[split:]

    device = (
        "cuda"
        if torch.cuda.is_available()
        else "mps"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available()
        else "cpu"
    )
    print(f"[FTW India RGB Fine-Tuning] Device: {device} | Train: {len(train_pairs)} | Val: {len(val_pairs)}")

    train_loader = DataLoader(FTWIndiaRGBDataset(train_pairs, augment=True), batch_size=batch_size, shuffle=True)
    val_loader = DataLoader(FTWIndiaRGBDataset(val_pairs, augment=False), batch_size=batch_size, shuffle=False)

    model = smp.Unet(
        encoder_name="resnet34",
        encoder_weights="imagenet",
        in_channels=3,
        classes=3,
    ).to(device)

    ce_weights = torch.tensor([0.5, 1.0, 3.2], device=device)
    ce_loss_fn = nn.CrossEntropyLoss(weight=ce_weights, ignore_index=255)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)

    best_score = -1.0
    best_metrics: dict[str, float] = {}
    out_ckpt = weights_dir / "ftw_india_rgb_effb3.pt"

    for epoch in range(1, epochs + 1):
        model.train()
        train_loss = 0.0
        for imgs, masks in train_loader:
            imgs, masks = imgs.to(device), masks.to(device)
            optimizer.zero_grad()
            logits = model(imgs)
            loss = 0.5 * ce_loss_fn(logits, masks) + 0.5 * multiclass_dice_loss(logits, masks)
            loss.backward()
            optimizer.step()
            train_loss += float(loss.item())
        scheduler.step()

        model.eval()
        val_int_ious: list[float] = []
        val_bnd_ious: list[float] = []
        with torch.no_grad():
            for imgs, masks in val_loader:
                imgs, masks = imgs.to(device), masks.to(device)
                m = compute_val_metrics(model(imgs), masks)
                val_int_ious.append(m["interior_iou"])
                val_bnd_ious.append(m["boundary_iou"])

        mean_int = float(np.mean(val_int_ious)) if val_int_ious else 0.0
        mean_bnd = float(np.mean(val_bnd_ious)) if val_bnd_ious else 0.0
        combo = 0.6 * mean_int + 0.4 * mean_bnd
        print(
            f"Epoch {epoch:02d}/{epochs} | Loss: {train_loss/len(train_loader):.4f} "
            f"| Val Interior IoU: {mean_int:.3f} | Val Boundary IoU: {mean_bnd:.3f}"
        )

        if combo > best_score:
            best_score = combo
            best_metrics = {
                "best_epoch": epoch,
                "train_chips": len(train_pairs),
                "val_chips": len(val_pairs),
                "val_interior_iou": round(mean_int, 4),
                "val_boundary_iou": round(mean_bnd, 4),
                "device": device,
                "encoder": "resnet34",
                "dataset": "Fields of The World (FTW) India + Zoom-17 RGB",
            }
            torch.save(model.state_dict(), out_ckpt)

    (weights_dir / "ftw_india_rgb_metrics.json").write_text(json.dumps(best_metrics, indent=2))
    print(f"[FTW India RGB Fine-Tuning] Saved best checkpoint to {out_ckpt}")
    print(json.dumps(best_metrics, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--epochs", type=int, default=14)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--lr", type=float, default=4e-4)
    args = parser.parse_args()
    train(args.epochs, args.batch_size, args.lr)
