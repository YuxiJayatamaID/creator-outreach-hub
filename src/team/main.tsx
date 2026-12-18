import { createRoot } from 'react-dom/client'
import '@fontsource-variable/nunito/wght.css'
import './team.css'
import { Hub } from './Hub'

const root = createRoot(document.getElementById('root')!)
if (import.meta.env.MODE === 'pilot') {
  import('./Pilot').then(({ Pilot }) => root.render(<Pilot />))
} else {
  import('./examples').then(({ examples }) => {
    let data = examples()
    try {
      const stored = localStorage.getItem('outreach:simulation:v1')
      if (stored) data = JSON.parse(stored)
    } catch {
      /* isolated ephemeral session */
    }
    root.render(<Hub initial={data} />)
  })
}
