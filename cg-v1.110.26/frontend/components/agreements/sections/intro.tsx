'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Check, ChevronRight, FileText } from 'lucide-react';
import type { SectionProps } from './_section-template';

type IntroSectionProps = SectionProps;

export function IntroSection({ onNext }: IntroSectionProps) {
  return (
    <Card>
      <CardHeader>
        <div className="text-center">
          <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <FileText className="w-8 h-8 text-primary" aria-hidden="true" />
          </div>
          <CardTitle className="text-3xl mb-4">Agreement Builder</CardTitle>
          <p className="text-lg text-muted-foreground mb-2">Build your custody agreement, one topic at a time</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="bg-primary/5 border border-primary/20 rounded-lg p-6">
          <h3 className="font-semibold text-foreground mb-3">Welcome</h3>
          <p className="text-muted-foreground mb-3">
            We’ll help you write a clear, detailed custody agreement. This will cover everything from daily schedules to holidays, medical decisions, and more.
          </p>
          <p className="text-muted-foreground">
            We’ll go through 18 topics to make sure your agreement is complete and covers all the situations that might come up.
          </p>
        </div>

        <div className="bg-cg-amber/10 border border-cg-amber/20 rounded-lg p-6">
          <h3 className="font-semibold text-foreground mb-3">Take your time</h3>
          <p className="text-muted-foreground">
            The more detail you provide now, the fewer disagreements you’re likely to have later. Each section is important and will help create a clear, fair agreement for your family.
          </p>
        </div>

        <div className="space-y-3">
          <h3 className="font-semibold text-foreground">What we’ll cover</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
            {[
              'Parent and children information',
              'Legal and physical custody',
              'Parenting schedule',
              'Holiday and vacation time',
              'Handoff procedures',
              'Child support and expenses',
              'Medical and healthcare',
              'Education decisions',
              'Communication',
              'Travel and relocation',
              'Dispute resolution',
              'Other provisions',
            ].map((item) => (
              <div key={item} className="flex items-start gap-2">
                <Check className="w-4 h-4 mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="text-muted-foreground">{item}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-border pt-6">
          <div className="flex flex-wrap gap-4 justify-between items-center">
            <p className="text-sm text-muted-foreground">
              Takes about 30–45 minutes
            </p>
            <Button onClick={onNext} size="lg">
              Start the agreement
              <ChevronRight className="w-4 h-4 ml-2" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
