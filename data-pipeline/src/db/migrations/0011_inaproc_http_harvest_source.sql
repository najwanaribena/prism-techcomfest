-- INAPROC Realisasi harvesting now uses direct Node fetch against the signed dashboard API
-- (x-request-time + reversed-base64 x-secret headers) instead of a headful Chrome/CDP session.
update sources
set access_method = 'Manual "Download CSV" + signed dashboard API harvest (Node fetch)',
    notes = 'Dashboard /dashboard-api requests are signed by JS with x-request-time and x-secret = base64(reverse(time)); PRISM calls the same endpoints directly with Node fetch (team permission confirmed 2026-12-18; see data-acquisition.md).'
where id = 'inaproc';
