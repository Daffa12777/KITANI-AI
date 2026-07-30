-- =====================================================================
-- Tabel cache rekomendasi resep AI (KITANI)
-- Tujuan: hemat kuota Gemini — hasil di-generate maksimal 1x/hari per
-- komposisi stok, bukan tiap kali user membuka halaman.
-- Jalankan di Supabase: SQL Editor → New query → Run.
-- =====================================================================

create table if not exists public.ai_recipe_cache (
  id              uuid primary key default gen_random_uuid(),
  recipe_date     date not null,
  stock_signature text not null,
  payload         jsonb not null,
  created_at      timestamptz not null default now()
);

-- Satu baris cache per tanggal (dipakai untuk upsert onConflict: 'recipe_date')
create unique index if not exists ai_recipe_cache_date_uidx
  on public.ai_recipe_cache (recipe_date);

-- Aktifkan RLS. Tidak dibuat policy apa pun secara sengaja:
-- tabel ini HANYA diakses dari server memakai service role (createAdminClient)
-- yang otomatis bypass RLS. Client tidak boleh mengaksesnya langsung.
alter table public.ai_recipe_cache enable row level security;

-- (Opsional) Bersihkan cache lama > 7 hari, jalankan manual/berkala:
-- delete from public.ai_recipe_cache where recipe_date < current_date - interval '7 days';