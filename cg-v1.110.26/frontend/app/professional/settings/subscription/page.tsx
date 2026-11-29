"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function SubscriptionRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/professional/settings?tab=subscription");
  }, [router]);

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20" role="status">
      <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">Opening your subscription settings…</p>
    </div>
  );
}
