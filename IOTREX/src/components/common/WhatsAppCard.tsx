import { useState } from 'react';
import { ExternalLink, Loader2, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/apiClient';
import { useFarmDataForWhatsApp, useRefreshWhatsAppStatus, useWhatsAppStatus } from '@/lib/whatsapp';

export function WhatsAppCard() {
  const { accessToken } = useAuth();
  const [chatUrl, setChatUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // While the farmer is in WhatsApp, look every few seconds whether the code has arrived.
  const { data, isPending } = useWhatsAppStatus(chatUrl !== '');
  const refresh = useRefreshWhatsAppStatus();
  const collect = useFarmDataForWhatsApp();
  const status = data?.data;
  const needsLogin = data?.error?.code === 'UNAUTHORIZED' || data?.error?.code === 'INVALID_TOKEN';
  if (status?.phone_ending && chatUrl) setChatUrl('');

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    setFailed(false);
    setFailed(!(await action().catch(() => false)));
    setBusy(false);
  };
  const connect = () =>
    run(async () => {
      const res = await apiRequest<{ url: string }>('/whatsapp/link', { method: 'POST', accessToken, body: JSON.stringify(await collect()) });
      if (res.data) setChatUrl(res.data.url);
      return res.success;
    });
  const disconnect = () =>
    run(async () => {
      const res = await apiRequest('/whatsapp/link', { method: 'DELETE', accessToken });
      await refresh();
      return res.success;
    });

  return (
    <Card className="border-border/80">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <MessageCircle className="h-4 w-4 text-emerald-700" /> IOTREX on WhatsApp
        </CardTitle>
        <CardDescription className="text-xs">
          Ask about watering, weather, crops, money and mandi prices in a WhatsApp chat. Your messages and farm figures go to Google Gemini.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 text-xs">
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : needsLogin ? (
          <p className="text-muted-foreground">Log in to connect WhatsApp.</p>
        ) : !status ? (
          <p className="text-muted-foreground">The IOTREX server could not be reached.</p>
        ) : !status.configured ? (
          <p className="text-muted-foreground">WhatsApp is not set up on this server yet.</p>
        ) : status.phone_ending ? (
          <>
            <p className="font-medium text-emerald-800">Connected to the number ending in {status.phone_ending}</p>
            <Button size="sm" variant="outline" onClick={disconnect} disabled={busy}>Disconnect WhatsApp</Button>
          </>
        ) : chatUrl ? (
          <>
            <Button size="sm" asChild>
              <a href={chatUrl} target="_blank" rel="noreferrer">
                Open WhatsApp <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </a>
            </Button>
            <p className="text-muted-foreground">Send the message that is already typed there. The code works for 15 minutes.</p>
          </>
        ) : (
          <Button size="sm" onClick={connect} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Connect WhatsApp
          </Button>
        )}
        {failed ? <p className="text-red-700">That did not work. Please try again.</p> : null}
      </CardContent>
    </Card>
  );
}
