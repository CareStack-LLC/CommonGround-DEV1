'use client';

import { useState, useEffect, useCallback } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { exportsAPI, CaseExport, ExportStatus } from '@/lib/api';

interface ExportListProps {
  caseId: string;
  onCreateNew?: () => void;
}

export function ExportList({ caseId, onCreateNew }: ExportListProps) {
  const [exports, setExports] = useState<CaseExport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const fetchExports = useCallback(
    () =>
      exportsAPI
        .listForCase(caseId)
        .then((response) => {
          setExports(response.exports);
          setError(null);
        })
        .catch((err: unknown) => {
          setError(
            err instanceof Error && err.message
              ? err.message
              : "We couldn't load your exports. Check your connection and try again."
          );
        })
        .finally(() => setIsLoading(false)),
    [caseId]
  );

  useEffect(() => {
    void fetchExports();
  }, [fetchExports]);

  const loadExports = () => {
    setIsLoading(true);
    setError(null);
    void fetchExports();
  };

  const handleDownload = async (exportItem: CaseExport) => {
    setDownloadingId(exportItem.id);
    try {
      const blob = await exportsAPI.download(exportItem.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CommonGround_Export_${exportItem.export_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Refresh to update download count
      void fetchExports();
    } catch (err: unknown) {
      alert(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't download this export. Try again."
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (exportItem: CaseExport) => {
    if (!confirm('Delete this export? This cannot be undone.')) return;

    try {
      await exportsAPI.delete(exportItem.id);
      void fetchExports();
    } catch (err: unknown) {
      alert(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't delete this export. Try again."
      );
    }
  };

  const getStatusColor = (status: ExportStatus) => {
    switch (status) {
      case 'completed':
        return 'text-cg-sage-dark bg-cg-sage-subtle';
      case 'downloaded':
        return 'text-cg-slate bg-cg-slate-subtle';
      case 'generating':
        return 'text-cg-amber-dark bg-cg-amber-subtle';
      case 'failed':
        return 'text-cg-error bg-cg-error-subtle';
      default:
        return 'text-muted-foreground bg-muted';
    }
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return 'N/A';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground" role="status">
        <Loader2 className="h-6 w-6 animate-spin text-cg-slate" aria-hidden="true" />
        <span>Loading your exports…</span>
      </div>
    );
  }

  if (error) {
    return (
      <Card className="bg-cg-error-subtle border-cg-error-subtle">
        <CardContent className="pt-6">
          <p className="text-cg-error-dark">{error}</p>
          <Button variant="outline" onClick={loadExports} className="mt-4">
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (exports.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <FileText className="h-10 w-10 mx-auto mb-4 text-muted-foreground" aria-hidden="true" />
          <h3 className="text-lg font-medium text-foreground mb-2">No exports yet</h3>
          <p className="text-muted-foreground mb-6">
            Court-ready exports you create show up here, ready to download.
          </p>
          {onCreateNew && (
            <Button onClick={onCreateNew}>Create an export</Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-medium">Export history</h3>
        {onCreateNew && (
          <Button onClick={onCreateNew}>New export</Button>
        )}
      </div>

      <div className="space-y-3">
        {exports.map(exportItem => (
          <Card key={exportItem.id}>
            <CardContent className="py-4">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="font-mono text-sm font-medium">
                      {exportItem.export_number}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${getStatusColor(
                        exportItem.status
                      )}`}
                    >
                      {exportItem.status}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground capitalize">
                      {exportItem.package_type}
                    </span>
                  </div>

                  <div className="text-sm text-muted-foreground space-y-1">
                    <p>
                      <span className="font-medium">Date range:</span>{' '}
                      {formatDate(exportItem.date_range_start)} - {formatDate(exportItem.date_range_end)}
                    </p>
                    <p>
                      <span className="font-medium">Created:</span>{' '}
                      {formatDate(exportItem.created_at)}
                      {exportItem.page_count && ` • ${exportItem.page_count} pages`}
                      {exportItem.file_size_bytes && ` • ${formatFileSize(exportItem.file_size_bytes)}`}
                    </p>
                    {exportItem.download_count > 0 && (
                      <p>
                        Downloaded {exportItem.download_count} time{exportItem.download_count !== 1 ? 's' : ''}
                      </p>
                    )}
                  </div>

                  {exportItem.claim_type && (
                    <p className="mt-2 text-sm">
                      <span className="font-medium">Claim:</span>{' '}
                      {exportItem.claim_type.replace(/_/g, ' ')}
                    </p>
                  )}

                  {exportItem.error_message && (
                    <p className="mt-2 text-sm text-cg-error">
                      This export couldn&apos;t be created: {exportItem.error_message}
                    </p>
                  )}
                </div>

                <div className="flex gap-2 ml-4">
                  {(exportItem.status === 'completed' || exportItem.status === 'downloaded') && (
                    <Button
                      size="sm"
                      onClick={() => handleDownload(exportItem)}
                      disabled={downloadingId === exportItem.id}
                    >
                      {downloadingId === exportItem.id ? 'Downloading…' : 'Download PDF'}
                    </Button>
                  )}
                  {exportItem.status === 'generating' && (
                    <Button size="sm" variant="outline" onClick={loadExports}>
                      Check status
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDelete(exportItem)}
                    className="text-cg-error hover:text-cg-error-dark"
                  >
                    Delete export
                  </Button>
                </div>
              </div>

              {exportItem.verification_url && (
                <div className="mt-3 pt-3 border-t border-border">
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium">Verify:</span>{' '}
                    <span className="font-mono">{exportItem.verification_url}</span>
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
