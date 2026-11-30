import XP from '../data/xp.json';

// XP pour passer du niveau n au suivant (spec §4) : base, puis +add par niveau selon la tranche.
export function xpRequired(n: number): number {
  let req = XP.base;
  for (let k = 2; k <= n; k++) req += XP.steps.find((s) => k <= s.until)!.add;
  return req;
}
