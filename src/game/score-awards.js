export function makeScoreAwards({ score, levelBonus, timeBonus }, reduced) {
  const startingScore = score - levelBonus - timeBonus;
  const amounts = [{ kind: 'level', points: levelBonus, duration: 1.2 }];
  if (timeBonus > 0) amounts.push({ kind: 'time', points: timeBonus, duration: 0.85 });

  let startsAt = 0.32;
  let from = startingScore;
  const awards = amounts.map(({ kind, points, duration }) => {
    const endsAt = startsAt + (reduced ? 0 : duration);
    const fadesAt = endsAt + (reduced ? 0.65 : 0.5);
    const hidesAt = fadesAt + (reduced ? 0 : 0.24);
    const award = { kind, points, from, startsAt, endsAt, fadesAt, hidesAt };
    startsAt = hidesAt + 0.11;
    from += points;
    return award;
  });
  return { awards, startingScore, duration: startsAt };
}

export function scoreAwardAt({ awards, startingScore }, elapsed) {
  let score = startingScore;
  for (const award of awards) {
    const { from, points, startsAt, endsAt, fadesAt, hidesAt } = award;
    if (elapsed < startsAt) break;
    const finished = elapsed >= endsAt;
    const progress = finished ? 1 : (elapsed - startsAt) / (endsAt - startsAt);
    score = from + Math.floor(points * progress);
    if (elapsed < hidesAt) {
      const opacity = elapsed > fadesAt ? (hidesAt - elapsed) / (hidesAt - fadesAt) : 1;
      return { score, award, opacity };
    }
  }
  return { score };
}
