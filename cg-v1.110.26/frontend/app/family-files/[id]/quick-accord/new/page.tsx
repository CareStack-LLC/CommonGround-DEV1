'use client';

import { useState, useRef, useEffect } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import { quickAccordsAPI, familyFilesAPI, FamilyFileDetail } from '@/lib/api';
import { safeCurrency } from '@/lib/format-utils';
import { errorMessage } from '@/components/schedule-v2/format';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { LockedFeatureCard } from '@/components/locked-feature-card';
import {
  ArrowLeft,
  Zap,
  AlertCircle,
  Send,
  Bot,
  User,
  CheckCircle,
  Plane,
  CalendarSync,
  PartyPopper,
  Moon,
  DollarSign,
  MoreHorizontal,
} from 'lucide-react';

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

/** Fields ARIA pulls out of the conversation (all optional, server-shaped). */
interface ExtractedData {
  title?: string;
  purpose_category?: string;
  event_date?: string;
  start_date?: string;
  end_date?: string;
  child_names?: string[];
  location?: string;
  has_shared_expense?: boolean;
  estimated_amount?: number | string | null;
  missing_info?: string[];
  [key: string]: unknown;
}

const CATEGORIES: { id: string; label: string; icon: LucideIcon; tone: string; message: string }[] = [
  { id: 'travel', label: 'Travel', icon: Plane, tone: 'text-cg-slate', message: 'I need to arrange a trip with the kids' },
  { id: 'schedule_swap', label: 'Schedule swap', icon: CalendarSync, tone: 'text-cg-sage', message: "I'd like to swap custody days" },
  { id: 'special_event', label: 'Special event', icon: PartyPopper, tone: 'text-cg-slate', message: "There's a special event I want to take the kids to" },
  { id: 'overnight', label: 'Overnight', icon: Moon, tone: 'text-cg-slate', message: 'I need to arrange an overnight stay' },
  { id: 'expense', label: 'Shared expense', icon: DollarSign, tone: 'text-cg-sage', message: 'I need to agree on a shared expense' },
  { id: 'other', label: 'Other', icon: MoreHorizontal, tone: 'text-muted-foreground', message: 'I have a situation I need to create an agreement for' },
];

function NewQuickAccordContent() {
  const router = useRouter();
  const params = useParams();
  const familyFileId = params.id as string;

  // Feature gate check
  const { hasAccess, isLoading: featureLoading } = useFeatureGate('quick_accords', { familyFileId });

  const [familyFile, setFamilyFile] = useState<FamilyFileDetail | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [extractedData, setExtractedData] = useState<ExtractedData | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    familyFilesAPI
      .get(familyFileId)
      .then((data) => alive && setFamilyFile(data))
      .catch((err) => alive && setError(errorMessage(err, "We couldn't load this Family File. Check your connection and refresh the page.")))
      .finally(() => alive && setIsLoading(false));
    return () => {
      alive = false;
    };
  }, [familyFileId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const startConversation = async () => {
    try {
      setIsSending(true);
      const result = await quickAccordsAPI.aria.start(familyFileId);
      setConversationId(result.conversation_id);
      setMessages([{ role: 'assistant', content: result.response }]);
      setExtractedData(result.extracted_data as ExtractedData);
      setIsReady(result.is_ready_to_create);
    } catch (err: unknown) {
      setError(errorMessage(err, "We couldn't start a conversation with ARIA. Try again in a moment."));
    } finally {
      setIsSending(false);
    }
  };

  const sendMessage = async () => {
    if (!inputValue.trim() || !conversationId || isSending) return;

    const userMessage = inputValue.trim();
    setInputValue('');
    setMessages((prev) => [...prev, { role: 'user', content: userMessage }]);

    try {
      setIsSending(true);
      const result = await quickAccordsAPI.aria.sendMessage(conversationId, userMessage);
      setMessages((prev) => [...prev, { role: 'assistant', content: result.response }]);
      setExtractedData(result.extracted_data as ExtractedData);
      setIsReady(result.is_ready_to_create);
    } catch (err: unknown) {
      setError(errorMessage(err, "We couldn't send your message. Check your connection and try again."));
    } finally {
      setIsSending(false);
    }
  };

  const createQuickAccord = async () => {
    if (!conversationId || !isReady) return;

    try {
      setIsCreating(true);
      const result = await quickAccordsAPI.aria.create(conversationId);
      router.push(`/family-files/${familyFileId}/quick-accord/${result.id}`);
    } catch (err: unknown) {
      setError(errorMessage(err, "We couldn't create this QuickAccord. Try again in a moment."));
    } finally {
      setIsCreating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!conversationId) {
        startConversation();
      } else {
        sendMessage();
      }
    }
  };

  // Feature gate - QuickAccords require Plus tier
  if (!featureLoading && !hasAccess) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="mb-6">
          <button
            type="button"
            onClick={() => router.back()}
            className="flex items-center gap-2 min-h-11 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        </div>
        <LockedFeatureCard
          feature="quick_accords"
          title="QuickAccords"
          description="Create one-time agreements quickly with ARIA's help. Good for schedule swaps, travel arrangements, special events, and shared expenses. Available with the Plus plan."
          icon={Zap}
          requiredTier="plus"
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12" role="status">
        <div className="text-center">
          <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin mx-auto" aria-hidden="true" />
          <p className="mt-4 text-muted-foreground font-medium">Loading your Family File…</p>
        </div>
      </div>
    );
  }

  const estimatedAmount = Number(extractedData?.estimated_amount);
  const hasEstimate = Number.isFinite(estimatedAmount) && estimatedAmount > 0;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Go back"
          onClick={() => router.back()}
          className="rounded-xl"
        >
          <ArrowLeft className="w-5 h-5 text-muted-foreground" />
        </Button>
        <div className="flex items-center gap-3">
          <Zap className="w-6 h-6 text-cg-amber" />
          <div>
            <h1 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
              New QuickAccord
            </h1>
            {familyFile?.title && (
              <p className="text-sm text-muted-foreground font-medium">
                {familyFile.title}
              </p>
            )}
          </div>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="rounded-2xl border-2" role="alert">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="font-medium">{error}</AlertDescription>
        </Alert>
      )}

      {/* Category Selector (before conversation starts) */}
      {!conversationId && (
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg font-bold" style={{ fontFamily: 'var(--font-serif)' }}>
              What kind of arrangement do you need?
            </CardTitle>
            <CardDescription className="font-medium">
              Pick a category to get started, or just tell ARIA what you need
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {CATEGORIES.map(({ id, label, icon: Icon, tone, message }) => (
                <button
                  key={id}
                  type="button"
                  className="h-auto py-5 px-4 flex flex-col items-center gap-2 bg-card border-2 border-border rounded-xl hover:border-cg-sage/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                  onClick={() => setInputValue(message)}
                >
                  <Icon className={`h-5 w-5 ${tone}`} />
                  <span className="font-bold text-sm text-foreground">{label}</span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Chat Interface */}
      <Card className="flex flex-col h-[500px] border-2 border-border rounded-2xl overflow-hidden">
        <CardHeader className="border-b-2 border-border pb-4">
          <div className="flex items-center gap-3">
            <Bot className="h-5 w-5 text-cg-sage" />
            <div>
              <CardTitle className="text-lg font-bold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>
                Chat with ARIA
              </CardTitle>
              <CardDescription className="font-medium">
                Describe your situation and ARIA will help draft the agreement
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        {/* Messages */}
        <CardContent className="flex-1 overflow-y-auto p-4 space-y-4 bg-muted/40" aria-live="polite">
          {messages.length === 0 && !conversationId && (
            <div className="text-center text-muted-foreground py-8">
              <Bot className="h-7 w-7 text-cg-sage mx-auto mb-4" />
              <p className="font-medium">Your conversation with ARIA shows up here. Pick a category above or describe what you need.</p>
            </div>
          )}

          {messages.map((message, index) => (
            <div
              key={index}
              className={`flex gap-3 ${message.role === 'user' ? 'justify-end' : ''}`}
            >
              {message.role === 'assistant' && (
                <div className="h-9 w-9 rounded-xl bg-cg-sage-subtle flex items-center justify-center flex-shrink-0">
                  <Bot className="h-4 w-4 text-cg-sage" />
                </div>
              )}
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                  message.role === 'user'
                    ? 'bg-cg-sage text-white'
                    : 'bg-card border-2 border-border text-foreground'
                }`}
              >
                <span className="sr-only">{message.role === 'user' ? 'You: ' : 'ARIA: '}</span>
                <p className="whitespace-pre-wrap text-sm font-medium">{message.content}</p>
              </div>
              {message.role === 'user' && (
                <div className="h-9 w-9 rounded-xl bg-cg-sage flex items-center justify-center flex-shrink-0">
                  <User className="h-4 w-4 text-white" />
                </div>
              )}
            </div>
          ))}

          {isSending && (
            <div className="flex gap-3" role="status">
              <div className="h-9 w-9 rounded-xl bg-cg-sage-subtle flex items-center justify-center">
                <Bot className="h-4 w-4 text-cg-sage animate-pulse" />
              </div>
              <div className="bg-card border-2 border-border rounded-2xl px-4 py-3">
                <span className="sr-only">ARIA is replying…</span>
                <div className="flex gap-1" aria-hidden="true">
                  <div className="w-2 h-2 bg-cg-sage rounded-full animate-bounce" />
                  <div className="w-2 h-2 bg-cg-sage rounded-full animate-bounce delay-100" />
                  <div className="w-2 h-2 bg-cg-sage rounded-full animate-bounce delay-200" />
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </CardContent>

        {/* Input */}
        <div className="border-t-2 border-border p-4 bg-card">
          {isReady && (
            <Alert className="mb-4 bg-cg-sage-subtle border-2 border-cg-sage-subtle rounded-xl" role="status">
              <CheckCircle className="h-4 w-4 text-cg-sage-dark" />
              <AlertDescription className="text-cg-sage-dark font-medium">
                Ready to create. Check the summary below, then select &ldquo;Create QuickAccord&rdquo;.
              </AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            <label htmlFor="quick-accord-message" className="sr-only">
              {conversationId ? 'Message to ARIA' : 'Describe what you need'}
            </label>
            <Input
              id="quick-accord-message"
              placeholder={conversationId ? 'Type your message…' : 'Describe what you need…'}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isSending || isCreating}
              className="flex-1 border-2 border-border rounded-xl focus:border-cg-sage/50"
            />
            {!conversationId ? (
              <Button
                type="button"
                onClick={startConversation}
                disabled={!inputValue.trim() || isSending}
                className="font-bold px-6 rounded-xl"
              >
                Start chat
              </Button>
            ) : isReady ? (
              <Button
                type="button"
                onClick={createQuickAccord}
                disabled={isCreating}
                className="font-bold px-4 rounded-xl"
              >
                {isCreating ? 'Creating QuickAccord…' : 'Create QuickAccord'}
              </Button>
            ) : (
              <Button
                type="button"
                size="icon"
                aria-label="Send message"
                onClick={sendMessage}
                disabled={!inputValue.trim() || isSending}
                className="rounded-xl"
              >
                <Send className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Extracted Data Preview */}
      {extractedData && Object.keys(extractedData).length > 0 && (
        <Card className="border-2 border-border rounded-2xl">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg font-bold flex items-center gap-3" style={{ fontFamily: 'var(--font-serif)' }}>
              <CheckCircle className="h-5 w-5 text-cg-sage-dark" />
              Summary so far
            </CardTitle>
            <CardDescription className="font-medium">
              What ARIA has gathered from your conversation
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              {extractedData.title && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Title</dt>
                  <dd className="font-bold text-foreground text-right">{extractedData.title}</dd>
                </div>
              )}
              {extractedData.purpose_category && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Category</dt>
                  <dd className="font-bold text-foreground capitalize text-right">{extractedData.purpose_category.replace('_', ' ')}</dd>
                </div>
              )}
              {extractedData.event_date && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Date</dt>
                  <dd className="font-bold text-foreground text-right">{extractedData.event_date}</dd>
                </div>
              )}
              {(extractedData.start_date || extractedData.end_date) && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Date range</dt>
                  <dd className="font-bold text-foreground text-right">
                    {extractedData.start_date} - {extractedData.end_date}
                  </dd>
                </div>
              )}
              {extractedData.child_names && extractedData.child_names.length > 0 && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Children</dt>
                  <dd className="font-bold text-foreground text-right">{extractedData.child_names.join(', ')}</dd>
                </div>
              )}
              {extractedData.location && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Location</dt>
                  <dd className="font-bold text-foreground text-right">{extractedData.location}</dd>
                </div>
              )}
              {extractedData.has_shared_expense && (
                <div className="flex justify-between items-center gap-4 py-2 border-b border-border">
                  <dt className="text-muted-foreground font-medium">Shared expense</dt>
                  <dd className="font-bold text-cg-sage-dark text-right">
                    {hasEstimate ? safeCurrency(estimatedAmount) : 'Amount not set yet'}
                  </dd>
                </div>
              )}
              {extractedData.missing_info && extractedData.missing_info.length > 0 && (
                <div className="mt-2 pt-3 border-t-2 border-cg-amber-subtle bg-cg-amber-subtle/50 -mx-6 px-6 pb-2 rounded-b-xl">
                  <dt className="inline text-muted-foreground font-medium">Still needed: </dt>
                  <dd className="inline text-cg-amber-dark font-bold">{extractedData.missing_info.join(', ')}</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function NewQuickAccordPage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background">
        <Navigation />
        <PageContainer className="pb-32">
          <NewQuickAccordContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
