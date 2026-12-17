import {createRoot} from 'react-dom/client'
import {connectPlugin} from '@host/plugin-sdk'
import {App} from './App'
import './styles.css'

async function start() {
    const container = document.getElementById('root')
    if (!container) throw new Error('缺少 #root 容器')
    const client = await connectPlugin()
    createRoot(container).render(<App client={client}/>)
}

void start()
