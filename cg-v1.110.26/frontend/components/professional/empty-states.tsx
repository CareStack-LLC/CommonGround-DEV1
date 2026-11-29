"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import Link from "next/link";
import {
  FolderOpen,
  MessageSquare,
  Calendar,
  FileText,
  Bell,
  Bot,
  Shield,
  Clock,
} from "lucide-react";

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  variant?: "default" | "minimal" | "dashed";
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionHref,
  onAction,
  variant = "default",
}: EmptyStateProps) {
  const baseClasses =
    variant === "dashed"
      ? "border-dashed border-2 border-border bg-muted"
      : variant === "minimal"
      ? "border-border bg-card"
      : "border-border bg-card";

  return (
    <Card className={baseClasses}>
      <CardContent className="py-16 text-center">
        <div className="flex flex-col items-center">
          {icon && (
            <div className="mb-4" aria-hidden="true">
              {icon}
            </div>
          )}
          <h3 className="text-lg font-semibold text-foreground mb-2">{title}</h3>
          <p className="text-sm text-muted-foreground max-w-sm mb-6">{description}</p>
          {actionLabel && (actionHref || onAction) && (
            <>
              {actionHref ? (
                <Link href={actionHref} className={buttonVariants({ variant: "default" })}>
                  {actionLabel}
                </Link>
              ) : (
                <Button onClick={onAction} variant="default">
                  {actionLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const ICON_CLASS = "h-12 w-12 text-muted-foreground/50";

// Pre-configured empty states for common scenarios
export function NoCasesEmpty() {
  return (
    <EmptyState
      icon={<FolderOpen className={ICON_CLASS} />}
      title="No cases yet"
      description="Cases you are assigned to appear here. Check your pending invitations to accept a new case."
      actionLabel="View pending invitations"
      actionHref="/professional/intake?tab=invitations"
    />
  );
}

export function NoMessagesEmpty() {
  return (
    <EmptyState
      icon={<MessageSquare className={ICON_CLASS} />}
      title="No messages"
      description="New messages from clients appear here."
      variant="minimal"
    />
  );
}

export function NoEventsEmpty() {
  return (
    <EmptyState
      icon={<Calendar className={ICON_CLASS} />}
      title="No upcoming events"
      description="No events are scheduled in the next 7 days. Hearings, deadlines and meetings you add appear here."
      variant="minimal"
    />
  );
}

export function NoReportsEmpty() {
  return (
    <EmptyState
      icon={<FileText className={ICON_CLASS} />}
      title="No reports yet"
      description="Compliance reports you generate appear here. Each report includes a SHA-256 hash so its contents can be checked later."
      actionLabel="Generate a report"
      actionHref="/professional/reports"
    />
  );
}

export function NoInvitationsEmpty() {
  return (
    <EmptyState
      icon={<Bell className={ICON_CLASS} />}
      title="No pending invitations"
      description="When a parent invites you to a case through the directory, the invitation appears here."
      variant="dashed"
    />
  );
}

export function NoIntakesEmpty() {
  return (
    <EmptyState
      icon={<Bot className={ICON_CLASS} />}
      title="No intake sessions"
      description="ARIA intake sessions you send to clients appear here."
      actionLabel="Create ARIA intake"
      actionHref="/professional/intake/new"
    />
  );
}

export function NoDataEmpty({ message = "No data for this period." }: { message?: string }) {
  return (
    <EmptyState
      icon={<Shield className={ICON_CLASS} />}
      title="No data for this period"
      description={message}
      variant="minimal"
    />
  );
}

export function ComingSoonEmpty({
  title = "Not available yet",
  description = "This feature is in development.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <EmptyState
      icon={<Clock className={ICON_CLASS} />}
      title={title}
      description={description}
      variant="dashed"
    />
  );
}
