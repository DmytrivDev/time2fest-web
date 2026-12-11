/**
 * Тег Google (Google Ads, контейнер GTM-W73XVK7C) — рішення власника 2026-12-11.
 * Стоїть першим у <head> кожної сторінки, але лише на робочому домені time2fest.com.
 * Google Consent Mode v2: за замовчуванням усе «denied»; згоду з плашки cookies (`t2f:guest:v1` → `consent`)
 * читаємо одразу, а зміни шле `GoogleConsentSync`. «Аналітика» → analytics_storage, «Реклама» → ad_*.
 * Без згоди тег не ставить cookies і шле лише знеособлені сигнали.
 */
export const GOOGLE_TAG_ID = 'GTM-W73XVK7C';

export const GOOGLE_TAG_SCRIPT = `(function(){var h=location.hostname;if(h!=='time2fest.com'&&h!=='www.time2fest.com')return;
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;
var c={};try{var s=JSON.parse(localStorage.getItem('t2f:guest:v1')||'null');c=(s&&s.state&&s.state.consent)||{};}catch(e){}
var a=c.answered&&c.analytics?'granted':'denied',m=c.answered&&c.marketing?'granted':'denied';
gtag('consent','default',{ad_storage:m,ad_user_data:m,ad_personalization:m,analytics_storage:a,wait_for_update:500});
gtag('js',new Date());
var j=document.createElement('script');j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id=${GOOGLE_TAG_ID}';document.head.appendChild(j);})();`;
