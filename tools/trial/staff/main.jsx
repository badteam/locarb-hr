import { createRoot } from 'react-dom/client'
import '@fontsource-variable/readex-pro/index.css'
import '../../../src/index.css'
import '../src/trial.css'
import { start } from './start.js'

const root = createRoot(document.getElementById('root'))
const SAY = ['', 'نجهز نسخة التجربة… أول مرة تاخذ شوي', 'باقي شوي…', 'نحط البيانات الخيالية…']
const wait = (n) => root.render(<div className="empty" style={{ paddingTop: 80 }}><span className="spinner" /><p>{SAY[n]}</p></div>)
wait(1)
Promise.all([start(wait), import('./app.jsx')]).then(([, m]) => root.render(<m.default />), (e) => root.render(<div className="empty" style={{ paddingTop: 80 }}>
  <p>نسخة التجربة ما اشتغلت على هالجهاز. افتحها من كمبيوتر أو حدّث المتصفح.</p><small className="ltr">{String(e?.message || e).slice(0, 200)}</small></div>))
