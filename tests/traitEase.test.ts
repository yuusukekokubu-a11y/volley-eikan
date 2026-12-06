import { describe, expect, it } from 'vitest';
import { TRAIT_EASE } from '../src/grow/constants';
import { easeChance, easeTier, pickByEase } from '../src/grow/traitEase';
import { Rng } from '../src/sim/rng';
import { TRAITS } from '../src/sim/traits';

describe('特能の取りやすさ', () => {
  it('段階の一覧はすべて実在する特能で、段階は1〜5', () => {
    for (const [id, tier] of Object.entries(TRAIT_EASE.tier)) {
      expect(TRAITS[id], id).toBeDefined();
      expect([1, 2, 3, 4, 5]).toContain(tier);
    }
  });
  it('青と赤（金・上位のサーブを除く）は、すべて段階が決めてある。金特はいつも段階5', () => {
    for (const t of Object.values(TRAITS)) {
      if (t.kind !== 'stat') continue;
      if (t.color === 'gold') { expect(easeTier(t.id)).toBe(5); continue; }
      if ((t.color === 'blue' || t.color === 'red') && !t.upgradeOf) expect(TRAIT_EASE.tier[t.id], t.id).toBeDefined();
    }
  });
  it('取りやすい特能ほど、重みで選ばれやすい', () => {
    const rng = new Rng(1);
    const n: Record<string, number> = { clutch: 0, feint: 0 };
    for (let i = 0; i < 4000; i++) n[pickByEase(rng, ['clutch', 'feint'])!]++;
    expect(easeChance('feint')).toBeGreaterThan(easeChance('clutch'));
    expect(n.feint).toBeGreaterThan(n.clutch * 5);
  });
});
