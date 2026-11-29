'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { familyFilesAPI } from '@/lib/api';
import { errorMessage } from '@/components/schedule-v2/format';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, CheckCircle, ArrowRight, Loader2, Home } from 'lucide-react';

export default function AcceptInvitationPage() {
    const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
    const router = useRouter();
    const params = useParams();
    const familyFileId = params.id as string;

    const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
    const [message, setMessage] = useState<string>('');

    useEffect(() => {
        // Wait for auth to initialize
        if (isAuthLoading) return;

        if (!isAuthenticated) {
            // Redirect to login/register if not authenticated
            const returnUrl = encodeURIComponent(`/family-files/${familyFileId}/accept`);
            router.push(`/login?returnUrl=${returnUrl}`);
            return;
        }

        let alive = true;
        familyFilesAPI
            .acceptInvitation(familyFileId)
            .then(() => {
                if (!alive) return;
                setStatus('success');
                setMessage("You've joined the Family File.");
            })
            .catch((err: unknown) => {
                if (!alive) return;
                console.error('Failed to accept invitation:', err);
                // Treat "already joined" as success
                if (err instanceof Error && err.message?.includes('already joined')) {
                    setStatus('success');
                    setMessage("You're already a member of this Family File.");
                } else {
                    setStatus('error');
                    setMessage(
                        errorMessage(
                            err,
                            "We couldn't accept this invitation. The link may have expired. Ask the other parent to send a new one."
                        )
                    );
                }
            });
        return () => {
            alive = false;
        };
    }, [isAuthenticated, isAuthLoading, familyFileId, router]);

    const handleContinue = () => {
        router.push(`/family-files/${familyFileId}`);
    };

    const handleDashboard = () => {
        router.push('/family-files');
    };

    if (isAuthLoading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-background" role="status">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <span className="sr-only">Loading your invitation…</span>
            </div>
        );
    }

    return (
        <div className="flex items-center justify-center min-h-screen bg-background p-4">
            <Card className="w-full max-w-md">
                <CardHeader className="text-center">
                    <div className="mx-auto mb-4 h-12 w-12 flex items-center justify-center">
                        {status === 'loading' && <Loader2 className="h-6 w-6 text-primary animate-spin" />}
                        {status === 'success' && <CheckCircle className="h-6 w-6 text-cg-sage-dark" />}
                        {status === 'error' && <AlertCircle className="h-6 w-6 text-destructive" />}
                    </div>
                    <CardTitle>Family File invitation</CardTitle>
                    <CardDescription>
                        {status === 'loading' && 'Joining the Family File…'}
                        {status === 'success' && "You're all set"}
                        {status === 'error' && "We couldn't accept this invitation"}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {status === 'success' && (
                        <Alert className="bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle" role="status">
                            <CheckCircle className="h-4 w-4 text-cg-sage-dark" />
                            <AlertDescription>{message}</AlertDescription>
                        </Alert>
                    )}

                    {status === 'error' && (
                        <Alert variant="destructive" role="alert">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{message}</AlertDescription>
                        </Alert>
                    )}

                    {status === 'loading' && (
                        <div className="text-center text-muted-foreground text-sm" role="status">
                            Connecting you to the shared Family File…
                        </div>
                    )}
                </CardContent>
                <CardFooter className="flex flex-col gap-2">
                    {status === 'success' && (
                        <Button className="w-full" onClick={handleContinue}>
                            Open Family File
                            <ArrowRight className="ml-2 h-4 w-4" />
                        </Button>
                    )}

                    {(status === 'error' || status === 'success') && (
                        <Button variant="outline" className="w-full" onClick={handleDashboard}>
                            <Home className="mr-2 h-4 w-4" />
                            Go to Family Files
                        </Button>
                    )}
                </CardFooter>
            </Card>
        </div>
    );
}
