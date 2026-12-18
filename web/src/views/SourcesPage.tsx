import { ExternalLink } from 'lucide-react';
import { getSources } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatDateWib } from '../services/formatters';
import { AboutData, ErrorPanel, OcdsAttribution, PageHeader, SkeletonRows, Tag } from '../components/ui';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';

export function SourcesPage() {
  const sourcesQuery = useApiQuery(() => getSources(), []);

  return (
    <div>
      <PageHeader title="Sumber data" description="Semua angka di PRISM berasal dari sumber publik berikut." />

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {sourcesQuery.loading ? (
          <SkeletonRows rows={5} />
        ) : sourcesQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={sourcesQuery.error} onRetry={sourcesQuery.reload} />
          </div>
        ) : (
          <ul className="divide-y">
            {(sourcesQuery.data ?? []).map((src) => (
              <li key={src.id}>
                <Collapsible className="group/src">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{src.name}</span>
                        <Tag tone={src.is_official ? 'emerald' : 'slate'}>{src.is_official ? 'Resmi' : 'Pihak ketiga'}</Tag>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {src.publisher}
                        {' · '}
                        {src.last_success_at ? `diperiksa ${formatDateWib(src.last_success_at, true)}` : 'belum diimpor'}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-[13px]">
                      {src.homepage_url && (
                        <a href={src.homepage_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                          Situs <ExternalLink className="size-3" />
                        </a>
                      )}
                      <CollapsibleTrigger className="text-muted-foreground hover:text-foreground">
                        <span className="group-data-[state=open]/src:hidden">Detail</span>
                        <span className="hidden group-data-[state=open]/src:inline">Tutup</span>
                      </CollapsibleTrigger>
                    </div>
                  </div>
                  <CollapsibleContent className="space-y-1 px-5 pb-4 text-[13px] text-muted-foreground data-[state=open]:animate-fade-up">
                    <p>
                      Lisensi:{' '}
                      {src.license_url && src.license ? (
                        <a href={src.license_url} target="_blank" rel="noreferrer" className="underline">
                          {src.license}
                        </a>
                      ) : (
                        (src.license ?? 'belum dicantumkan')
                      )}
                    </p>
                    {src.notes && <p>{src.notes}</p>}
                  </CollapsibleContent>
                </Collapsible>
              </li>
            ))}
          </ul>
        )}
      </div>

      <AboutData className="mt-4">
        <p>PRISM hanya menampilkan data yang ada di sumber dan tidak mengisi data kosong dengan perkiraan.</p>
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}
