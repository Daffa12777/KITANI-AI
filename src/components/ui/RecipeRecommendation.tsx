'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import {
  Sparkles, ChefHat, Clock, ShoppingCart, RefreshCw, Check, Gauge,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

// ——— tipe hasil dari /api/ai/recipes (samakan dgn recipeRecommender.ts) ———
interface RecipeIngredient {
  name: string
  qty: string
  productId: string | null
  available: boolean
}
interface AiRecipe {
  id: string
  name: string
  desc: string
  difficulty: 'Mudah' | 'Sedang' | 'Sulit'
  durationMin: number
  ingredients: RecipeIngredient[]
  steps: string[]
}

const GREEN = '#0A4C3E'
const GREEN_SOFT = '#71BC68'

export default function RecipeRecommendation() {
  const router = useRouter()
  const [recipes, setRecipes] = useState<AiRecipe[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  const load = useCallback(async (refresh = false) => {
    refresh ? setRefreshing(true) : setLoading(true)
    setError(false)
    try {
      const res = await fetch(`/api/ai/recipes${refresh ? '?refresh=1' : ''}`)
      const data = await res.json()
      setRecipes(data.recipes ?? [])
      if (data.error) setError(true)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Tambahkan semua bahan yang tersedia ke keranjang (pola sama spt HomeClient)
  const belanjaBahan = async (recipe: AiRecipe) => {
    setAdding(recipe.id)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const productIds = recipe.ingredients
        .filter((i) => i.available && i.productId)
        .map((i) => i.productId as string)

      for (const productId of productIds) {
        const { data: existing } = await supabase
          .from('carts')
          .select('id, quantity')
          .eq('user_id', user.id)
          .eq('product_id', productId)
          .maybeSingle()

        if (existing) {
          await supabase
            .from('carts')
            .update({ quantity: existing.quantity + 1, updated_at: new Date().toISOString() })
            .eq('id', existing.id)
        } else {
          await supabase.from('carts').insert({ user_id: user.id, product_id: productId, quantity: 1 })
        }
      }
      router.push('/keranjang')
    } finally {
      setAdding(null)
    }
  }

  // —— Skeleton loading ——
  if (loading) {
    return (
      <section className="px-4 mt-6">
        <Header refreshing={false} onRefresh={() => {}} />
        <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-[260px] h-[190px] rounded-2xl animate-pulse"
              style={{ background: 'rgba(113,188,104,0.12)' }} />
          ))}
        </div>
      </section>
    )
  }

  // —— Kosong / gagal (jangan pecah halaman) ——
  if (!recipes.length) {
    if (error) {
      return (
        <section className="px-4 mt-6">
          <Header refreshing={refreshing} onRefresh={() => load(true)} />
          <div className="rounded-2xl p-4 text-sm text-center"
            style={{ background: '#F4FAF3', color: '#5b6b5b' }}>
            Rekomendasi resep belum bisa dimuat. Coba lagi nanti.
          </div>
        </section>
      )
    }
    return null // stok belum cukup — tidak menampilkan apa-apa
  }

  return (
    <section className="px-4 mt-6">
      <Header refreshing={refreshing} onRefresh={() => load(true)} />

      <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar snap-x">
        {recipes.map((r) => {
          const avail = r.ingredients.filter((i) => i.available).length
          const isOpen = openId === r.id
          return (
            <div key={r.id}
              className="min-w-[268px] max-w-[268px] rounded-2xl overflow-hidden snap-start flex flex-col bg-white"
              style={{ border: '1px solid rgba(113,188,104,0.18)', boxShadow: '0 2px 10px rgba(10,76,62,0.05)' }}>

              {/* Header gradient hijau + badge AI */}
              <div className="px-4 pt-3 pb-3" style={{ background: `linear-gradient(120deg, ${GREEN} 0%, #0d6b55 60%, #1a8a6a 100%)` }}>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full mb-2"
                  style={{ background: 'rgba(255,209,102,0.95)', color: '#0A4C3E' }}>
                  <Sparkles size={12} /> Resep dari Stok
                </span>
                <h3 className="text-white font-bold text-[15px] leading-snug line-clamp-2">{r.name}</h3>
                <div className="flex items-center gap-3 mt-1.5 text-white/85 text-[11px]">
                  <span className="inline-flex items-center gap-1"><Clock size={12} /> {r.durationMin} mnt</span>
                  <span className="inline-flex items-center gap-1"><Gauge size={12} /> {r.difficulty}</span>
                </div>
              </div>

              {/* Body */}
              <div className="px-4 py-3 flex-1 flex flex-col">
                <p className="text-[12px] leading-snug mb-2 line-clamp-2" style={{ color: '#5b6b5b' }}>{r.desc}</p>

                {/* Chip bahan */}
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {r.ingredients.map((ing, i) => (
                    <span key={i}
                      className="text-[11px] px-2 py-0.5 rounded-full"
                      style={ing.available
                        ? { background: 'rgba(113,188,104,0.15)', color: GREEN }
                        : { background: '#FFF3CD', color: '#856404' }}>
                      {ing.name}{ing.available ? '' : ' •'}
                    </span>
                  ))}
                </div>

                {/* Langkah (toggle) */}
                {isOpen && (
                  <ol className="text-[12px] mb-3 pl-4 list-decimal" style={{ color: '#41514a' }}>
                    {r.steps.map((s, i) => <li key={i} className="mb-1 leading-snug">{s}</li>)}
                  </ol>
                )}

                <div className="mt-auto flex items-center gap-2">
                  <button
                    onClick={() => belanjaBahan(r)}
                    disabled={adding === r.id || avail === 0}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold text-white py-2 rounded-xl transition-opacity disabled:opacity-60"
                    style={{ background: GREEN }}>
                    {adding === r.id
                      ? <><Check size={14} /> Menambah…</>
                      : <><ShoppingCart size={14} /> Belanja Bahan ({avail})</>}
                  </button>
                  <button
                    onClick={() => setOpenId(isOpen ? null : r.id)}
                    className="text-[12px] font-semibold px-3 py-2 rounded-xl"
                    style={{ background: 'rgba(113,188,104,0.14)', color: GREEN }}>
                    {isOpen ? 'Tutup' : 'Cara'}
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Header({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-2">
        <ChefHat size={18} color={GREEN_SOFT} />
        <div>
          <h2 className="font-bold text-[15px]" style={{ color: '#0A4C3E' }}>Rekomendasi Resep Hari Ini</h2>
          <p className="text-[11px]" style={{ color: '#8a978a' }}>Dibuat otomatis dari bahan yang tersedia</p>
        </div>
      </div>
      <button onClick={onRefresh} disabled={refreshing}
        className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 rounded-lg"
        style={{ color: GREEN, background: 'rgba(113,188,104,0.12)' }}>
        <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Ganti
      </button>
    </div>
  )
}