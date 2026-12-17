// Province key shared by LKPP institution names and SiRUP location labels. A fixed normalisation,
// not similarity matching:
//   "Pemerintah Daerah Provinsi D. I. Yogyakarta" and "DI Yogyakarta" -> "diyogyakarta"
//   "Kepulauan Bangka Belitung" and "Kep. Bangka Belitung"            -> "kepulauanbangkabelitung"
export function provinceKey(name: string): string {
  return name
    .replace(/^Pemerintah Daerah\s+/i, '')
    .replace(/^Provinsi\s+/i, '')
    .replace(/\bKep\.\s*/gi, 'Kepulauan ')
    .toLowerCase()
    .replace(/[.\s]/g, '');
}
