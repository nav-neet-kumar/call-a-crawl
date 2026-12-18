const matrix=document.querySelector('.matrix');
const filters=document.querySelectorAll('[data-show]');
for(const filter of filters){
 filter.addEventListener('click',()=>{
  for(const button of filters)button.setAttribute('aria-pressed',String(button===filter));
  matrix.dataset.show=filter.dataset.show;
 });
}
