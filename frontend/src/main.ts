import { createApp } from 'vue'
import 'vue-echarts/style.css'
import './style.css'
import App from './App.vue'
import router from './router'

createApp(App).use(router).mount('#app')
