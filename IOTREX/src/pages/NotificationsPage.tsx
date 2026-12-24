import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ExternalLink, Mail, MessageSquare, Smartphone } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { AreaStateBadge, ClassificationBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/States';
import { WhatsAppCard } from '@/components/common/WhatsAppCard';
import { useFarmContext } from '@/context/FarmContext';
import type { AreaState } from '@/types/iotrex';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageReveal } from '@/components/ui/craft';
import { cn } from '@/lib/utils';

interface NotificationItem {
  id: string;
  farmId: string;
  category: string;
  title: string;
  description: string;
  severity: AreaState;
  sectionName: string;
  source: string;
  createdAt: string;
  read: boolean;
  archived: boolean;
  actionLabel: string;
  actionRoute: string;
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const { activeFarm } = useFarmContext();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [showArchived, setShowArchived] = useState(false);

  const visibleItems = useMemo(
    () =>
      items.filter(
        (n) =>
          (n.farmId === activeFarm?.id || !activeFarm) &&
          (showArchived ? n.archived : !n.archived)
      ),
    [items, activeFarm, showArchived]
  );

  const unreadCount = visibleItems.filter((n) => !n.read).length;

  const markRead = (id: string, read: boolean) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read } : n)));
  };

  const markAllRead = () => {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const toggleArchive = (id: string) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, archived: !n.archived } : n)));
  };

  return (
    <PageReveal className="space-y-6">
      <PageHeader
        pageNumber="15"
        title="Notifications"
        description="Farm alerts with direct links to affected zones, field records, and Crop Doctor."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Account & Support' }, { label: 'Notifications' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="IN-APP INBOX" />
            <span className="rounded-full bg-accent px-2.5 py-0.5 font-mono text-xs font-semibold text-primary tabular-nums">
              {unreadCount} unread
            </span>
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowArchived((s) => !s)}
            >
              {showArchived ? 'View Active Inbox' : 'View Archived'}
            </Button>
            <Button size="sm" onClick={markAllRead} disabled={unreadCount === 0}>
              <CheckCheck className="mr-1.5 h-4 w-4" /> Mark All Read
            </Button>
          </>
        }
      />

      {/* Honest Channel Configuration Status */}
      <Card className="border-border/80">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Notification Delivery Channels</CardTitle>
          <CardDescription className="text-xs">
            External channels are never shown as active until credentials are configured on the backend.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
            <Bell className="h-3.5 w-3.5" /> In-App: Active
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-muted-foreground">
            <Smartphone className="h-3.5 w-3.5" /> Browser Push: Not configured
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-muted-foreground">
            <Mail className="h-3.5 w-3.5" /> Email: Not configured
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-muted-foreground">
            <MessageSquare className="h-3.5 w-3.5" /> SMS: Not configured
          </span>
        </CardContent>
      </Card>

      <WhatsAppCard />

      {visibleItems.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={showArchived ? 'No archived notifications' : 'Inbox is clear'}
          description="Geographical area alerts, satellite updates, and irrigation reminders will appear here."
        />
      ) : (
        <div className="space-y-3">
          {visibleItems.map((n) => (
            <div
              key={n.id}
              className={cn(
                'flex flex-col gap-3 rounded-xl border p-4 transition-colors sm:flex-row sm:items-start sm:justify-between',
                n.read ? 'border-border/80 bg-card' : 'border-primary/40 bg-emerald-50/30'
              )}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <AreaStateBadge state={n.severity} />
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                    {n.category}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {n.createdAt}
                  </span>
                </div>
                <p className="text-sm font-semibold text-foreground">{n.title}</p>
                <p className="text-xs text-muted-foreground">{n.description}</p>
                <p className="text-[11px] text-muted-foreground">
                  Section: <strong className="text-foreground">{n.sectionName}</strong> · Source: {n.source}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs"
                  onClick={() => {
                    markRead(n.id, true);
                    navigate(n.actionRoute);
                  }}
                >
                  {n.actionLabel}
                  <ExternalLink className="ml-1.5 h-3 w-3" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs"
                  onClick={() => markRead(n.id, !n.read)}
                >
                  {n.read ? 'Mark unread' : 'Mark read'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-muted-foreground"
                  onClick={() => toggleArchive(n.id)}
                >
                  {n.archived ? 'Restore' : 'Archive'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </PageReveal>
  );
}
