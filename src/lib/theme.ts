/** Runs before the page paints so there is no flash of the wrong theme. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('theme')||'light';if(t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;
