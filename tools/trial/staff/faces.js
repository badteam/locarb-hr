// Drawn faces for the invented people: nobody real. One face per number; a "punch photo" is the same face with another background and tilt.
const LOOK = { '02': ['#C68642', '#2B1B12', 'beard'], '04': ['#A9714B', '#1D1512', 'moustache'], '05': ['#E0AC69', '#6B2D5C', 'scarf'], '06': ['#8D5524', '#111111', 'cap'], '07': ['#D9A066', '#1F6B45', 'scarf'], '08': ['#C68642', '#3B2417', 'glasses'], '09': ['#E8BE90', '#2F4B7C', 'scarf'] }
export async function face(n, punch) {
  const [skin, dark, kind] = LOOK[n], c = document.createElement('canvas'); c.width = c.height = 360
  const x = c.getContext('2d'), disc = (cx, cy, r, f, ry = r) => { x.fillStyle = f; x.beginPath(); x.ellipse(cx, cy, r, ry, 0, 0, 7); x.fill() }
  x.fillStyle = punch ? '#B9C4BD' : '#E6F2EA'; x.fillRect(0, 0, 360, 360)
  if (punch) { x.fillStyle = '#98A69D'; x.fillRect(0, 0, 130, 360); x.translate(180, 190); x.rotate(n % 2 ? 0.07 : -0.08); x.translate(-172, -182) }
  disc(180, 372, 130, kind === 'scarf' ? dark : '#1F6B45', 90)
  disc(180, 178, 100, dark, 118); if (kind === 'scarf') disc(180, 290, 84, dark, 50)
  disc(180, 190, 78, skin, 92)
  if (kind === 'cap') { x.fillStyle = '#1F6B45'; x.fillRect(92, 70, 176, 62); x.fillRect(80, 122, 200, 16) }
  if (kind === 'beard') { disc(180, 246, 66, dark, 44); disc(180, 226, 50, skin, 32) }
  for (const e of [150, 210]) { disc(e, 180, 11, '#fff', 8); disc(e, 181, 6, '#16201A') }
  if (kind === 'glasses') { x.strokeStyle = '#16201A'; x.lineWidth = 6; for (const e of [150, 210]) { x.beginPath(); x.arc(e, 181, 24, 0, 7); x.stroke() } x.beginPath(); x.moveTo(174, 181); x.lineTo(186, 181); x.stroke() }
  x.strokeStyle = '#7A3B2E'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.arc(180, 226, 24, 0.4, 2.7); x.stroke()
  if (kind === 'moustache') { x.fillStyle = dark; x.fillRect(148, 212, 64, 13) }
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))
}
