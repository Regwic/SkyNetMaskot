const notice = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Понятно');
if (notice) {
  const banner = notice.parentElement.parentElement;
  if (sessionStorage.getItem('skynet-cookie-dismissed')) banner.hidden = true;
  notice.addEventListener('click', () => {
    banner.hidden = true;
    banner.style.display = 'none';
    sessionStorage.setItem('skynet-cookie-dismissed', '1');
  });
  if (banner.hidden) banner.style.display = 'none';
}
