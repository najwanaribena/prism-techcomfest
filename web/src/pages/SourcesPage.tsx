import { ExternalLink } from 'lucide-react';
import { getSources } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatDateWib } from '../services/formatters';
import { ErrorPanel, OcdsAttribution, SkeletonRows, Tag } from '../components/ui';

export function SourcesPage() {
  const sourcesQuery = useApiQuery(() => getSources(), []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Sumber & Metodologi</h1>
        <p className="mt-1 text-sm text-slate-600">
          Daftar sumber data publik, lisensi, pembaruan terakhir, serta perbedaan jenis nilai uang.
        </p>
      </div>

      {/* Sources table */}
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Daftar Sumber Data</h2>
        </div>
        {sourcesQuery.loading ? (
          <SkeletonRows rows={4} />
        ) : sourcesQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={sourcesQuery.error} onRetry={sourcesQuery.reload} />
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {(sourcesQuery.data ?? []).map((src) => (
              <div key={src.id} className="px-5 py-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{src.name}</h3>
                      <Tag tone={src.is_official ? 'emerald' : 'slate'}>
                        {src.is_official ? 'Resmi' : 'Pihak ketiga'}
                      </Tag>
                      <Tag tone={src.last_success_at ? 'blue' : 'amber'}>
                        {src.last_success_at ? 'Aktif' : 'Belum diimpor'}
                      </Tag>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">Penerbit: {src.publisher}</p>
                  </div>
                  {src.homepage_url && (
                    <a
                      href={src.homepage_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                    >
                      Situs sumber <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <dl className="grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-500">Lisensi</dt>
                    <dd className="text-slate-800">
                      {src.license_url && src.license ? (
                        <a
                          href={src.license_url}
                          target="_blank"
                          rel="noreferrer"
                          className="underline hover:text-slate-900"
                        >
                          {src.license}
                        </a>
                      ) : (
                        (src.license ?? 'Belum dicantumkan')
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Pembaruan terakhir</dt>
                    <dd className="text-slate-800 tabular-nums">
                      {src.last_success_at ? formatDateWib(src.last_success_at, true) : 'Belum ada'}
                    </dd>
                  </div>
                </dl>
                {src.notes && <p className="text-xs text-slate-600">{src.notes}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Money types glossary */}
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Perbedaan jenis nilai uang (tidak boleh dicampur)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="px-4 py-2.5">Istilah</th>
                <th className="px-4 py-2.5">Arti</th>
                <th className="px-4 py-2.5">Sumber</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[
                ['Pagu (rencana)', 'Batas anggaran yang direncanakan', 'SiRUP, OCDS plan'],
                ['Perkiraan HPS*', 'Dugaan HPS (belum dikonfirmasi penerbit)', 'OCDS ICW'],
                ['Nilai penetapan pemenang', 'Hasil pemilihan; bukan nilai kontrak atau pembayaran', 'OCDS ICW'],
                ['Nilai RUP 2025', 'Total rencana belanja tingkat instansi', 'Portal Satu Data LKPP'],
                ['Realisasi 2025', 'Total realisasi tingkat instansi', 'Portal Satu Data LKPP'],
                ['Realisasi PDN 2025', 'Bagian realisasi untuk Produk Dalam Negeri', 'Portal Satu Data LKPP'],
              ].map(([label, meaning, source]) => (
                <tr key={label}>
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{label}</td>
                  <td className="px-4 py-2.5 text-slate-700">{meaning}</td>
                  <td className="px-4 py-2.5 text-slate-600">{source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="space-y-1.5 text-xs text-slate-500">
        <p>
          Catatan: aplikasi ini hanya menampilkan data yang tersedia dari sumber publik di atas dan
          tidak mengisi data yang kosong dengan angka perkiraan.
        </p>
        <OcdsAttribution />
      </div>
    </div>
  );
}
