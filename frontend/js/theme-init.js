// Script clássico no <head>: aplica o tema antes do primeiro paint para a página não piscar
(function () {
  var root = document.documentElement;
  var dark;
  try {
    var saved = localStorage.getItem('datadesk.theme');
    dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  } catch (error) {
    dark = false;
  }
  root.dataset.theme = dark ? 'dark' : 'light';

  // Só quem tem JavaScript esconde conteúdo para revelar depois. Se os módulos falharem
  // (rede, navegador antigo), nada pode continuar invisível.
  root.classList.add('js');
  addEventListener('load', function () {
    if (!root.dataset.ready) root.classList.remove('js');
  });
})();
