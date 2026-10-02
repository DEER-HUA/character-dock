import React from 'react'
import ReactDOM from 'react-dom/client'
import './style.css'

function App(): React.JSX.Element {
  return (
    <main>
      <h1>Character Dock</h1>
      <p>桌面客户端开发中</p>
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
