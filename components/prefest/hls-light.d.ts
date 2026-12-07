// Легка збірка hls.js (`hls.js/light`, без субтитрів, альтернативного звуку й DRM) — у пакеті без власних типів;
// API той самий, що в повної.
declare module 'hls.js/light' {
  import Hls from 'hls.js';
  export default Hls;
}
