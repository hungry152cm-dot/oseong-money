// Supabase 연결 정보. 비워두면 "이 기기에만 저장" 모드(테스트용)로 동작합니다.
// 설정 방법은 README.md 참고.
// anon key는 공개되어도 되는 키입니다. (데이터는 PIN이 맞아야만 읽고 쓸 수 있게 DB 함수로 막혀 있음)
window.APP_CONFIG = {
  SUPABASE_URL: 'https://ndqmpguitahiklnxjnaf.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_AL2y6Hdv_l0Qt-85gE5Meg_RlnPsA0V', // publishable 키 (공개돼도 되는 키)
};
