import { useStore } from './store'

type Dict = Record<string, string>
const en: Dict = {
  home: 'Home', library: 'Profiles', versions: 'Versions', mods: 'Mods', servers: 'Servers', friends: 'Friends',
  downloads: 'Downloads', performance: 'Performance', settings: 'Settings', play: 'Play', playing: 'Playing', stop: 'Stop',
  welcome: 'Welcome back', welcomeNew: 'Welcome to NEE Launcher', addAccount: 'Add account', newProfile: 'New profile',
  recentlyPlayed: 'Recently played', friendsOnline: 'Friends online', favoriteServers: 'Favorite servers', news: 'Latest Minecraft news',
  installedVersions: 'Installed versions', downloadActivity: 'Download activity', noProfile: 'Create a profile to start playing'
}
const es: Dict = {
  home: 'Inicio', library: 'Perfiles', versions: 'Versiones', mods: 'Mods', servers: 'Servidores', friends: 'Amigos',
  downloads: 'Descargas', performance: 'Rendimiento', settings: 'Ajustes', play: 'Jugar', playing: 'Jugando', stop: 'Detener',
  welcome: 'Bienvenido de nuevo', welcomeNew: 'Bienvenido a NEE Launcher', addAccount: 'Añadir cuenta', newProfile: 'Nuevo perfil',
  recentlyPlayed: 'Jugado recientemente', friendsOnline: 'Amigos conectados', favoriteServers: 'Servidores favoritos', news: 'Noticias de Minecraft',
  installedVersions: 'Versiones instaladas', downloadActivity: 'Actividad de descargas', noProfile: 'Crea un perfil para empezar a jugar'
}
const fr: Dict = {
  home: 'Accueil', library: 'Profils', versions: 'Versions', mods: 'Mods', servers: 'Serveurs', friends: 'Amis',
  downloads: 'Téléchargements', performance: 'Performances', settings: 'Paramètres', play: 'Jouer', playing: 'En jeu', stop: 'Arrêter',
  welcome: 'Bon retour', welcomeNew: 'Bienvenue sur NEE Launcher', addAccount: 'Ajouter un compte', newProfile: 'Nouveau profil',
  recentlyPlayed: 'Joué récemment', friendsOnline: 'Amis en ligne', favoriteServers: 'Serveurs favoris', news: 'Actualités Minecraft',
  installedVersions: 'Versions installées', downloadActivity: 'Téléchargements récents', noProfile: 'Créez un profil pour commencer'
}
const de: Dict = {
  home: 'Start', library: 'Profile', versions: 'Versionen', mods: 'Mods', servers: 'Server', friends: 'Freunde',
  downloads: 'Downloads', performance: 'Leistung', settings: 'Einstellungen', play: 'Spielen', playing: 'Im Spiel', stop: 'Beenden',
  welcome: 'Willkommen zurück', welcomeNew: 'Willkommen beim NEE Launcher', addAccount: 'Konto hinzufügen', newProfile: 'Neues Profil',
  recentlyPlayed: 'Zuletzt gespielt', friendsOnline: 'Freunde online', favoriteServers: 'Lieblingsserver', news: 'Minecraft-Neuigkeiten',
  installedVersions: 'Installierte Versionen', downloadActivity: 'Download-Aktivität', noProfile: 'Erstelle ein Profil, um zu spielen'
}
const pt: Dict = {
  home: 'Início', library: 'Perfis', versions: 'Versões', mods: 'Mods', servers: 'Servidores', friends: 'Amigos',
  downloads: 'Downloads', performance: 'Desempenho', settings: 'Configurações', play: 'Jogar', playing: 'Jogando', stop: 'Parar',
  welcome: 'Bem-vindo de volta', welcomeNew: 'Bem-vindo ao NEE Launcher', addAccount: 'Adicionar conta', newProfile: 'Novo perfil',
  recentlyPlayed: 'Jogados recentemente', friendsOnline: 'Amigos online', favoriteServers: 'Servidores favoritos', news: 'Notícias do Minecraft',
  installedVersions: 'Versões instaladas', downloadActivity: 'Atividade de downloads', noProfile: 'Crie um perfil para começar a jogar'
}
const dicts: Record<string, Dict> = { en, es, fr, de, pt }

export function useT() {
  const lang = useStore((s) => s.settings?.language ?? 'en')
  const d = dicts[lang] ?? en
  return (k: keyof typeof en) => d[k] ?? en[k]
}
export const LANGUAGES = [
  { id: 'en', label: 'English' }, { id: 'es', label: 'Español' }, { id: 'fr', label: 'Français' }, { id: 'de', label: 'Deutsch' }, { id: 'pt', label: 'Português' }
]
