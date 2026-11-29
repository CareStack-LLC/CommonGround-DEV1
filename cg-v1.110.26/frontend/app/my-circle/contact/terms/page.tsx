'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Shield, Eye, Video, Scale, Users, CheckCircle2, Loader2 } from 'lucide-react';
import { myCircleAPI } from '@/lib/api';
import { Button } from '@/components/ui/button';

export default function ContactTermsPage() {
  const router = useRouter();
  const [isAccepting, setIsAccepting] = useState(false);
  const [error, setError] = useState('');

  const handleAccept = async () => {
    setIsAccepting(true);
    setError('');

    try {
      await myCircleAPI.acceptTerms('1.0');

      // Update localStorage
      const loginData = localStorage.getItem('circle_login_data');
      if (loginData) {
        const parsed = JSON.parse(loginData);
        parsed.terms_accepted = true;
        localStorage.setItem('circle_login_data', JSON.stringify(parsed));
      }

      router.push('/my-circle/contact/dashboard');
    } catch (err) {
      setError("We couldn't save your answer. Check your connection and try again.");
      console.error('Terms acceptance error:', err);
    } finally {
      setIsAccepting(false);
    }
  };

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-lg">
        {/* Logo + Header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-3 mb-4">
            <Shield className="w-7 h-7 text-cg-sage" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-foreground">Circle</h1>
          </div>
          <p className="text-muted-foreground">
            Welcome. Before you connect, please read and accept these terms.
          </p>
        </div>

        {/* Terms Card */}
        <div className="bg-card rounded-2xl border border-border p-6 space-y-6">
          <h2 className="text-xl font-bold text-foreground text-center">
            Communication safety terms
          </h2>

          <p className="text-sm text-muted-foreground text-center">
            CommonGround puts child safety first. By using Circle, you agree to the following:
          </p>

          {/* Terms List */}
          <div className="space-y-4">
            <TermItem
              icon={<Eye className="w-5 h-5" aria-hidden="true" />}
              title="ARIA safety monitoring"
              description="All messages, voice calls, and video calls are monitored by ARIA, our child-safety system, to protect children from harmful content."
            />

            <TermItem
              icon={<Video className="w-5 h-5" aria-hidden="true" />}
              title="Call recording"
              description="Video and voice calls may be recorded for safety and legal documentation purposes. Recordings are securely stored."
            />

            <TermItem
              icon={<Scale className="w-5 h-5" aria-hidden="true" />}
              title="Legal proceedings"
              description="Communication records, including messages and call logs, may be used as evidence in legal proceedings related to the child's welfare."
            />

            <TermItem
              icon={<Users className="w-5 h-5" aria-hidden="true" />}
              title="Parent control"
              description="Parents control all access permissions and can review communications at any time. They may adjust or revoke your communication privileges."
            />
          </div>

          {/* Error */}
          {error && (
            <div role="alert" className="bg-cg-error-subtle border border-cg-error/30 rounded-lg p-3 text-sm text-cg-error text-center">
              {error}
            </div>
          )}

          {/* Accept Button */}
          <Button
            type="button"
            size="lg"
            onClick={handleAccept}
            disabled={isAccepting}
            className="w-full"
          >
            {isAccepting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                Saving…
              </>
            ) : (
              <>
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                Accept terms and continue
              </>
            )}
          </Button>

          <p className="text-sm text-muted-foreground text-center">
            By selecting &quot;Accept terms and continue,&quot; you agree to the terms above.
            These terms help keep children safe on CommonGround.
          </p>
        </div>
      </div>
    </main>
  );
}

function TermItem({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex gap-3">
      <div className="flex-shrink-0 pt-0.5 text-cg-sage">
        {icon}
      </div>
      <div>
        <h3 className="font-semibold text-foreground text-sm">
          {title}
        </h3>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {description}
        </p>
      </div>
    </div>
  );
}
