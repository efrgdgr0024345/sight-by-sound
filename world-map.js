// Standalone ES module. No browser, network, storage or detector dependencies.
export const schema = 'sbs.survey/1'

function requireValue(ok, message) {
  if (!ok) throw new RangeError(message)
}

function point(value) {
  requireValue(Array.isArray(value) && value.length === 3 &&
    Array.from(value).every(n => Number.isFinite(n) && Math.abs(n) <= 1000),
    'Expected three finite coordinates in metres.')
  return [...value]
}

const distance = (a,b) => Math.hypot(...a.map((n,i) => n-b[i]))
const round = n => Math.round(n*100)/100

// Two surveyed floor corners remove translation and yaw. Gravity supplies up.
// Do not stretch the geometry to make an incorrect baseline fit the room.
export function alignment(room, origin, right) {
  requireValue(typeof room?.name === 'string' && room.name.trim() && room.name.length <= 60 &&
    [room.width,room.length].every(n => Number.isFinite(n) && n >= .5 && n <= 100),
    'Choose a measured room.')
  const [x,y,z] = point(origin)
  const [u,v,w] = point(right)
  const length = Math.hypot(u-x,w-z)
  requireValue(Math.abs(v-y) <= .12 && Math.abs(length-room.width) <= Math.max(.1,room.width*.05),
    'Corners disagree with the room width or floor level. Measure both again.')
  const c = (u-x)/length, s = (w-z)/length
  return value => {
    const [a,b,d] = point(value)
    const X = (a-x)*c + (d-z)*s, Y = (d-z)*c - (a-x)*s
    requireValue(X >= -.1 && Y >= -.1 && X <= room.width+.1 && Y <= room.length+.1 &&
      b-y >= -.15 && b-y <= 10, 'Point outside the measured room. Check the corners and aim again.')
    return [Math.min(room.width,Math.max(0,X)), Math.min(room.length,Math.max(0,Y)), Math.max(0,b-y)]
  }
}

// Validate and copy only the public wire fields. The caller owns storage.
export function readSurvey(data, room) {
  requireValue(data?.schema === schema, 'Unsupported survey format.')
  requireValue(room && ['name','width','length'].every(k => data.room?.[k] === room[k]),
    'Select the matching room name and dimensions first.')
  const project = alignment(room,data.origin,data.right)
  requireValue(Array.isArray(data.samples) && data.samples.length > 0 && data.samples.length <= 200,
    'A survey needs 1 to 200 measurements.')
  const samples = Array.from(data.samples, sample => {
    const {kind,name,time} = sample ?? {}
    requireValue(['item','wall'].includes(kind) && typeof name === 'string' && name.trim() &&
      name.length <= 60 && !/^person$/i.test(name.trim()) && Number.isSafeInteger(time) && time > 0,
      'Each measurement needs an item or wall, a distinct name and a timestamp.')
    const result = {kind,name:name.trim(),time,point:point(sample.point)}
    const p = project(result.point)
    if (kind === 'wall') {
      result.end = point(sample.end)
      const q = project(result.end)
      if (sample.vertices !== undefined) {
        requireValue(Array.isArray(sample.vertices) && sample.vertices.length <= 12, 'Invalid wall outline.')
        result.vertices=Array.from(sample.vertices, value=>{
          const v=point(value)
          project(v)
          return v
        })
      }
      requireValue(Math.hypot(p[0]-q[0],p[1]-q[1]) >= .2, 'Wall endpoints must be at least 20 cm apart.')
    }
    return result
  })
  const {name,width,length} = room
  const survey={schema,room:{name,width,length},origin:point(data.origin),right:point(data.right),samples}
  if (data.cloud !== undefined) {
    requireValue(Array.isArray(data.cloud) && data.cloud.length <= 1000, 'Invalid surface point count.')
    survey.cloud=Array.from(data.cloud, row => {
      requireValue(Array.isArray(row) && row.length===4 && Number.isSafeInteger(row[3]) &&
        row[3]>0 && row[3]<=8640000000000000, 'Invalid timed surface point.')
      project(row.slice(0,3))
      return [...row]
    })
  }
  return survey
}

// Rebuild from independent sessions so removing a bad survey is reversible.
export function buildMap(room, surveys) {
  const groups = new Map()
  for (const input of surveys) {
    const survey = readSurvey(input,room)
    const project = alignment(room,survey.origin,survey.right)
    for (const {kind,name,time,point,end} of survey.samples) {
      const key = kind+'/'+name.toLowerCase()
      if (!groups.has(key)) groups.set(key,[])
      const p = project(point)
      // Walls represent a footprint. Different scans may hit different heights.
      const coords = end ? [...p.slice(0,2),...project(end).slice(0,2)] : p
      groups.get(key).push({kind,name,time,coords})
    }
  }
  return Array.from(groups.values(), rows => {
    rows.sort((a,b) => b.time-a.time)
    const {kind,name,time,coords} = rows[0]
    const accepted = [coords]
    let spread = 0
    for (const row of rows.slice(1)) {
      let p = row.coords
      if (kind === 'wall') {
        const reverse = [...p.slice(2),...p.slice(0,2)]
        if (distance(reverse,coords) < distance(p,coords)) p = reverse
      }
      const delta = distance(p,coords)
      if (delta > .35) break // Do not average through a move or a tracking jump.
      spread = Math.max(spread,delta)
      accepted.push(p)
    }
    const [x,y,a,b] = coords.map((_,i) => round(accepted.reduce((sum,p) => sum+p[i],0)/accepted.length))
    return {kind,name,time,x,y,...(kind==='wall'?{endX:a,endY:b}:{height:a}),
      count:accepted.length,spread:round(spread),conflict:accepted.length !== rows.length}
  })
}
