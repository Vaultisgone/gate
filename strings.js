(() => {
 const stage=document.querySelector('.mobile-stage'),button=document.querySelector('.motion-toggle');
 const marks=['eac','vanguard','battleye','netease'];
 stage.innerHTML=marks.map(name=>`<div class="rig"><div class="weight"><img class="engraving" src="assets/${name}.png" alt=""></div><div class="hitch"></div></div>`).join('');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');let paused=false;
 try{paused=sessionStorage.getItem('marionette-still')==='1'}catch{}
 function sync(){button.hidden=reduced.matches;button.textContent=paused?'Resume motion':'Pause motion';document.body.classList.toggle('mobile-still',paused||document.hidden)}
 button.onclick=()=>{paused=!paused;try{sessionStorage.setItem('marionette-still',paused?'1':'0')}catch{} sync()};reduced.addEventListener('change',sync);document.addEventListener('visibilitychange',sync);sync();
})();
