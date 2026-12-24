// Browsers block JavaScript modules on pages opened straight from disk.
if (location.protocol === 'file:') {
  document.getElementById('app').textContent =
    'This page needs a web server to run. In this folder, run “npm start”, then open http://localhost:8770.';
}
