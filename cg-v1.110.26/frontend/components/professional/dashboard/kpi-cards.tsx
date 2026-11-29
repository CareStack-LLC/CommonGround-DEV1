"use client";

import { Card, Metric, Text, Flex, Grid } from "@tremor/react";
import {
  FolderOpen,
  MessageSquare,
  UserPlus,
  Gavel,
  Clock,
} from "lucide-react";
import Link from "next/link";

interface KPIData {
  title: string;
  metric: number | string;
  delta?: number;
  deltaType?: "increase" | "decrease" | "unchanged";
  icon: React.ReactNode;
  href: string;
  color: "teal" | "amber" | "blue" | "purple" | "emerald";
  suffix?: string;
}

interface KPICardsProps {
  caseCount: number;
  pendingIntakes: number;
  unreadMessages: number;
  pendingApprovals: number;
  upcomingCourtDates?: number;
}

/** Flat token colour for each card's icon (no gradients). */
const ICON_CLASS: Record<KPIData["color"], string> = {
  teal: "text-cg-sage",
  amber: "text-cg-amber",
  blue: "text-cg-slate",
  purple: "text-cg-slate-dark",
  emerald: "text-cg-sage-dark",
};

export function KPICards({
  caseCount,
  pendingIntakes,
  unreadMessages,
  pendingApprovals,
  upcomingCourtDates = 0,
}: KPICardsProps) {
  const kpiData: KPIData[] = [
    {
      title: "Active cases",
      metric: caseCount,
      icon: <FolderOpen className="h-5 w-5" aria-hidden="true" />,
      href: "/professional/cases",
      color: "teal",
    },
    {
      title: "New leads",
      metric: pendingIntakes,
      icon: <UserPlus className="h-5 w-5" aria-hidden="true" />,
      href: "/professional/intake?tab=aria&status=pending",
      color: "amber",
    },
    {
      title: "Court dates",
      metric: upcomingCourtDates,
      icon: <Gavel className="h-5 w-5" aria-hidden="true" />,
      href: "/professional/calendar",
      color: "purple",
    },
    {
      title: "Unread messages",
      metric: unreadMessages,
      icon: <MessageSquare className="h-5 w-5" aria-hidden="true" />,
      href: "/professional/messages?filter=unread",
      color: "blue",
    },
    {
      title: "Pending approvals",
      metric: pendingApprovals,
      icon: <Clock className="h-5 w-5" aria-hidden="true" />,
      href: "/professional/intake?tab=invitations&status=pending",
      color: "emerald",
    },
  ];

  return (
    <Grid numItemsSm={2} numItemsLg={5} className="gap-4">
      {kpiData.map((item, index) => {
        const value = item.suffix ? `${item.metric}${item.suffix}` : item.metric;
        return (
          <Link
            key={index}
            href={item.href}
            aria-label={`${item.title}: ${value}`}
            className="rounded-[var(--portal-radius-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2"
          >
            <Card className="transition-colors border-border hover:border-cg-sage/40">
              <Flex justifyContent="start" className="space-x-3">
                <div className={`shrink-0 ${ICON_CLASS[item.color]}`}>{item.icon}</div>
                <div className="flex-1 min-w-0">
                  <Text className="text-muted-foreground text-sm font-semibold truncate">
                    {item.title}
                  </Text>
                  <Flex
                    justifyContent="start"
                    alignItems="baseline"
                    className="space-x-2 truncate"
                  >
                    <Metric className="text-foreground truncate">{value}</Metric>
                  </Flex>
                </div>
              </Flex>
            </Card>
          </Link>
        );
      })}
    </Grid>
  );
}
