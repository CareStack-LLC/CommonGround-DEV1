"use client";

import Link from "next/link";
import { Scale, Lock, FileText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Court-professional sign-in isn't open yet. The old screen accepted a shared
 * demo access code; that was removed, and real verified sign-in for court
 * professionals hasn't been built. Until then this page says so plainly.
 */
export default function CourtLoginPage() {
  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center pb-2">
          <div className="mx-auto w-16 h-16 bg-cg-slate-subtle rounded-2xl flex items-center justify-center mb-4">
            <Scale className="h-8 w-8 text-cg-slate" aria-hidden="true" />
          </div>
          <CardTitle className="text-2xl">Court portal</CardTitle>
          <CardDescription>Sign-in for court professionals isn&apos;t open yet</CardDescription>
        </CardHeader>

        <CardContent className="pt-4 space-y-4 text-sm text-muted-foreground">
          <p>
            We&apos;re finishing verified sign-in for judges, guardians ad litem and court staff.
            Until it opens, parents can export their records and share them with you directly.
          </p>
          <p>
            If you&apos;ve already registered, your registration stays on file.
          </p>
          <div className="pt-4 border-t border-border space-y-2 text-xs">
            <p className="flex items-center gap-2">
              <FileText className="h-3.5 w-3.5 text-cg-slate" aria-hidden="true" />
              Questions about a case? Ask the parent to send you an export.
            </p>
            <p className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-cg-slate" aria-hidden="true" />
              Court access will be verified, time-limited and logged.
            </p>
          </div>
          <p className="text-center">
            <Link href="/" className="text-cg-slate hover:underline font-medium">
              Back to CommonGround
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
