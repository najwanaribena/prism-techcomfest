import type { Metadata } from 'next';
import { ContactLink, LegalPage } from '../../components/legal/LegalPage';

export const metadata: Metadata = { title: 'Kebijakan Privasi - Prism' };
export const dynamic = 'force-dynamic'; // CONTACT_EMAIL is read at request time

export default function PrivacyPage() {
  return (
    <LegalPage title="Kebijakan Privasi">
      <p>
        PRISM (Public Resource Intelligence &amp; Spending Monitor) adalah aplikasi web untuk menjelajahi data publik
        pengadaan barang/jasa pemerintah Indonesia. Halaman data dapat dibuka tanpa akun. Akun hanya diperlukan untuk
        ikut berdiskusi di forum.
      </p>

      <section>
        <h2>Data yang kami simpan</h2>
        <ul>
          <li>
            <b>Akun:</b> nama dan alamat email. Jika mendaftar dengan email, kata sandi disimpan sebagai hash (scrypt),
            bukan teks aslinya.
          </li>
          <li>
            <b>Masuk dengan Google:</b> kami hanya meminta nama, alamat email, dan ID akun Google Anda (cakupan{' '}
            <code>openid</code>, <code>email</code>, <code>profile</code>). Kami tidak mengakses kontak, berkas, atau
            data Google lain, dan tidak menyimpan token akses Google.
          </li>
          <li>
            <b>Status verifikasi email</b> dan waktu pembuatan akun.
          </li>
          <li>
            <b>Isi forum:</b> topik dan komentar yang Anda tulis. Isi forum bersifat publik dan ditampilkan bersama nama
            Anda.
          </li>
          <li>
            <b>Sesi:</b> setelah masuk, browser menyimpan cookie <code>prism_session</code> (httpOnly, berlaku 7 hari).
            Saat masuk dengan Google, cookie sementara <code>prism_google_oauth</code> dipakai selama maksimal 10
            menit untuk keamanan proses masuk.
          </li>
        </ul>
      </section>

      <section>
        <h2>Yang tidak kami lakukan</h2>
        <ul>
          <li>Tidak menjual, menyewakan, atau membagikan data akun kepada pihak lain.</li>
          <li>Tidak memasang iklan, analitik pihak ketiga, atau pelacak lintas situs.</li>
          <li>Tidak memakai data akun untuk keperluan selain menjalankan fitur akun dan forum.</li>
        </ul>
      </section>

      <section>
        <h2>Penyimpanan dan pihak yang terlibat</h2>
        <p>
          Data akun disimpan di basis data PostgreSQL milik tim PRISM, terpisah dari basis data pengadaan. Lalu lintas
          situs melewati Cloudflare (jaringan dan keamanan). Jika Anda memilih masuk dengan Google, proses masuk
          ditangani Google sesuai kebijakan privasi Google.
        </p>
      </section>

      <section>
        <h2>Data pengadaan</h2>
        <p>
          Data pengadaan yang ditampilkan berasal dari sumber publik (antara lain SiRUP, INAPROC, LKPP, dan data OCDS
          ICW), lengkap dengan sumber dan waktu pengambilannya. Nama penyedia dan instansi berasal dari sumber tersebut.
        </p>
      </section>

      <section>
        <h2>Hak Anda</h2>
        <p>
          Anda dapat meminta salinan data akun Anda, perbaikan, atau penghapusan akun beserta isi forum Anda. Kirim
          permintaan melalui <ContactLink />. Penghapusan akun juga menghapus sesi dan isi forum milik akun tersebut.
        </p>
      </section>

      <section>
        <h2>Perubahan</h2>
        <p>Jika kebijakan ini berubah, tanggal di atas akan diperbarui.</p>
      </section>
    </LegalPage>
  );
}
