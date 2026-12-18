// Track textured patches across a short baseline. Local expansion is
// the fractional change in spacing between neighbouring tracks.
export const W = 160, H = 120
export function tracks(a,b) {
  const points = []
  for(let y=12;y<H-11;y+=6) for(let x=12;x<W-11;x+=6) {
    const i=y*W+x
    let contrast=0
    for(let j=-3;j<=3;j++) for(let k=-3;k<=3;k++)
      contrast+=Math.abs(a[i+j*W+k]-a[i])
    if(contrast<480) continue
    let best=Infinity, second=Infinity, dx,dy
    for(let v=-8;v<=8;v++) for(let u=-8;u<=8;u++) {
      let error=0
      const offset=v*W+u
      for(let j=-3;j<=3 && error<second;j++) {
        for(let p=i+j*W-3;p<=i+j*W+3;p++) error+=Math.abs(a[p]-b[p+offset])
      }
      if(error<best) {
        second=best; best=error; dx=u; dy=v
      } else if(error<second) second=error
    }
    if(best<900 && best<second*.92) points.push({x,y,dx,dy})
  }
  return points
}

export function expansion(points, seconds) {
  const rates=[[],[],[]]
  for(const p of points) {
    let sum=0, weight=0, count=0
    for(const q of points) {
      const x=q.x-p.x, y=q.y-p.y, d=x*x+y*y
      if(d<100 || d>625) continue
      const u=q.dx-p.dx, v=q.dy-p.dy
      if(u*u+v*v>36) continue
      sum+=x*u+y*v
      weight+=d
      count++
    }
    if(count>=4) rates[Math.floor(p.x*3/W)].push(sum/weight/seconds)
  }
  // A wide object can straddle a boundary. Give more weight to the
  // zone carrying most of the expanding surface than to a narrow edge.
  const support=rates.map(r=>r.filter(value=>value>.14).length)
  const largest=Math.max(1,...support)
  return rates.map((r,zone)=>{
    // Require a cluster of expanding patches, not just one outlier.
    r.sort((a,b)=>b-a)
    const rate=r[Math.max(4,Math.floor(r.length*.24))] || 0
    const strength=Math.max(0,Math.min(1,(rate-.14)/.85))
    return strength*support[zone]/largest
  })
}

export function cue(level) {
  return {interval: 850-690*level, gain:.07+.24*level}
}

// A large central pattern can span all three zones. Small differences in
// patch counts should not switch an equally strong centre signal to one ear.
export function directionFor(levels) {
  const peak=Math.max(...levels)
  if(peak<=.08)return -1
  if(levels[1]>=peak*.85)return 1
  return levels.indexOf(peak)
}
