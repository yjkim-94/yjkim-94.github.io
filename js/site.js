// 아직 링크가 없는 자리표시자는 클릭해도 맨 위로 튀지 않게 한다.
document.querySelectorAll('a[aria-disabled="true"]').forEach(function (a) {
  a.addEventListener("click", function (e) { e.preventDefault(); });
});
