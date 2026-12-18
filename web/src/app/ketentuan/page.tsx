import type { Metadata } from 'next';
import { ContactLink, LegalPage } from '../../components/legal/LegalPage';

export const metadata: Metadata = { title: 'Ketentuan Layanan | PRISM' };
export const dynamic = 'force-dynamic';

export default function TermsPage() {
  return (
    <LegalPage title="Ketentuan Layanan">
      <section>
        <h2>Tentang PRISM</h2>
        <p>
          PRISM adalah lapisan analisis di atas data publik pengadaan pemerintah Indonesia. PRISM bukan marketplace,
          bukan layanan resmi pemerintah, dan bukan alat untuk menuduh pihak mana pun.
        </p>
      </section>

      <section>
        <h2>Data dan indikator</h2>
        <ul>
          <li>
            Data diambil dari sumber publik dan dapat tertinggal, tidak lengkap, atau keliru di sumbernya. Selalu cek
            sumber asli yang ditautkan di setiap halaman.
          </li>
          <li>
            Indikator dan pola yang ditampilkan berarti &quot;perlu ditinjau&quot;, bukan bukti pelanggaran.
          </li>
          <li>
            Perbandingan harga dengan toko daring hanya pembanding kasar: spesifikasi, ongkos kirim, dan garansi bisa
            berbeda.
          </li>
        </ul>
      </section>

      <section>
        <h2>Akun dan forum</h2>
        <ul>
          <li>Gunakan nama dan email yang benar, dan jaga kerahasiaan kata sandi Anda.</li>
          <li>
            Tulis dengan sopan dan berbasis data. Dilarang menuduh tanpa dasar, menyebarkan data pribadi orang lain,
            spam, ujaran kebencian, atau konten yang melanggar hukum.
          </li>
          <li>Tim PRISM dapat menghapus konten atau menonaktifkan akun yang melanggar ketentuan ini.</li>
        </ul>
      </section>

      <section>
        <h2>Batasan tanggung jawab</h2>
        <p>
          PRISM disediakan apa adanya. Tim PRISM tidak bertanggung jawab atas keputusan yang diambil hanya berdasarkan
          tampilan di aplikasi ini tanpa memeriksa sumber resminya.
        </p>
      </section>

      <section>
        <h2>Kontak</h2>
        <p>
          Pertanyaan dan laporan dapat dikirim melalui <ContactLink />. Lihat juga{' '}
          <a href="/privasi">Kebijakan Privasi</a>.
        </p>
      </section>
    </LegalPage>
  );
}
