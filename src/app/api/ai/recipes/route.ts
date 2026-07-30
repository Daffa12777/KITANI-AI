import { NextRequest, NextResponse } from 'next/server'
import { getRecipeRecommendations } from '@/lib/ai/recipeRecommender'

// Selalu dinamis — hasil bergantung stok terkini
export const dynamic = 'force-dynamic'

/**
 * GET /api/ai/recipes            → ambil rekomendasi (pakai cache harian bila ada)
 * GET /api/ai/recipes?refresh=1  → paksa generate ulang dari stok terbaru
 */
export async function GET(req: NextRequest) {
  try {
    const refresh = req.nextUrl.searchParams.get('refresh') === '1'
    const result = await getRecipeRecommendations({ refresh })
    return NextResponse.json(result)
  } catch (e) {
    const message = e instanceof Error ? e.message : 'unknown'
    console.error('[api/ai/recipes] Error:', message)
    return NextResponse.json(
      { recipes: [], cached: false, error: 'Gagal membuat rekomendasi resep' },
      { status: 500 }
    )
  }
}