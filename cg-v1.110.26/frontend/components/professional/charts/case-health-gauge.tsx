"use client";

import { Card } from "@/components/ui/card";
import { Shield, TrendingUp, TrendingDown, Minus } from "lucide-react";

interface CaseHealthGaugeProps {
  score: number;
  trend?: "up" | "down" | "stable";
  label?: string;
  subtitle?: string;
}

const BANDS = [
  { min: 90, label: "90–100", color: "var(--cg-sage)", barClass: "bg-cg-sage" },
  { min: 75, label: "75–89", color: "var(--cg-slate)", barClass: "bg-cg-slate" },
  { min: 60, label: "60–74", color: "var(--cg-amber)", barClass: "bg-cg-amber" },
  { min: 0, label: "Below 60", color: "var(--cg-amber-dark)", barClass: "bg-cg-amber-dark" },
];

const TREND_TEXT = {
  up: "Trend: up",
  down: "Trend: down",
  stable: "Trend: stable",
} as const;

export function CaseHealthGauge({
  score,
  trend = "stable",
  label = "Compliance score",
  subtitle = "Overall score for this case",
}: CaseHealthGaugeProps) {
  const band = BANDS.find((b) => score >= b.min) ?? BANDS[BANDS.length - 1];
  const circumference = 2 * Math.PI * 70;
  const offset = circumference - (score / 100) * circumference;

  const getTrendIcon = () => {
    if (trend === "up") return <TrendingUp className="h-4 w-4 text-cg-sage" aria-hidden="true" />;
    if (trend === "down") return <TrendingDown className="h-4 w-4 text-cg-amber" aria-hidden="true" />;
    return <Minus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
  };

  return (
    <Card className="border-border">
      <div className="p-6">
        <div className="flex items-center gap-3 mb-6">
          <Shield className="h-5 w-5 text-cg-sage" aria-hidden="true" />
          <div>
            <h3 className="text-lg font-bold text-foreground">{label}</h3>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
        </div>

        <div className="relative flex items-center justify-center">
          {/* SVG Gauge */}
          <svg
            className="transform -rotate-90"
            width="200"
            height="200"
            role="img"
            aria-label={`${label}: ${score} out of 100, band ${band.label}. ${TREND_TEXT[trend]}.`}
          >
            {/* Background circle */}
            <circle
              cx="100"
              cy="100"
              r="70"
              fill="none"
              stroke="var(--border)"
              strokeWidth="12"
            />
            {/* Progress circle */}
            <circle
              cx="100"
              cy="100"
              r="70"
              fill="none"
              stroke={band.color}
              strokeWidth="12"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              strokeLinecap="round"
              className="transition-all duration-500"
            />
          </svg>

          {/* Center content */}
          <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
            <div className="text-5xl font-bold text-foreground">{score}</div>
            <div className="text-sm font-medium text-muted-foreground mt-1">out of 100</div>
            <div className="flex items-center gap-1 mt-2">
              {getTrendIcon()}
              <span className="text-sm font-semibold text-muted-foreground">{TREND_TEXT[trend]}</span>
            </div>
          </div>
        </div>

        <ul className="mt-6 grid grid-cols-4 gap-2" aria-label="Score bands">
          {BANDS.map((b) => (
            <li
              key={b.label}
              className={`text-center p-2 rounded-lg ${b === band ? "bg-cg-sage-subtle" : "bg-muted"}`}
              aria-current={b === band ? "true" : undefined}
            >
              <p className="text-xs text-muted-foreground font-semibold mb-1">{b.label}</p>
              <div className={`h-1.5 rounded-full ${b.barClass}`} aria-hidden="true" />
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
