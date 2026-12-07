// Tự sinh bởi scripts/gen-stickers.mjs — sticker tự vẽ của PiChat (SVG, dùng tự do)
export const STICKER_PACKS = [
 {
  "id": "pi",
  "name": "Bé Pi",
  "items": [
   {
    "id": "pi/hi",
    "name": "Xin chào",
    "tags": "chào hi hello"
   },
   {
    "id": "pi/love",
    "name": "Yêu",
    "tags": "yêu thương tim love"
   },
   {
    "id": "pi/haha",
    "name": "Haha",
    "tags": "cười haha vui"
   },
   {
    "id": "pi/wow",
    "name": "Wow",
    "tags": "ngạc nhiên wow bất ngờ"
   },
   {
    "id": "pi/sad",
    "name": "Buồn",
    "tags": "buồn khóc sad"
   },
   {
    "id": "pi/angry",
    "name": "Giận",
    "tags": "giận tức angry"
   },
   {
    "id": "pi/ok",
    "name": "OK",
    "tags": "ok đồng ý like được"
   },
   {
    "id": "pi/thanks",
    "name": "Cảm ơn",
    "tags": "cảm ơn thanks"
   },
   {
    "id": "pi/sleepy",
    "name": "Buồn ngủ",
    "tags": "ngủ mệt ngủ ngon"
   },
   {
    "id": "pi/cool",
    "name": "Ngầu",
    "tags": "ngầu cool kính"
   },
   {
    "id": "pi/kiss",
    "name": "Hôn",
    "tags": "hôn kiss chụt"
   },
   {
    "id": "pi/think",
    "name": "Suy nghĩ",
    "tags": "suy nghĩ hmm think"
   }
  ]
 },
 {
  "id": "chu",
  "name": "Lời chào",
  "items": [
   {
    "id": "chu/chao",
    "name": "Chào bạn",
    "tags": "chào hello"
   },
   {
    "id": "chu/camon",
    "name": "Cảm ơn",
    "tags": "cảm ơn thanks"
   },
   {
    "id": "chu/okna",
    "name": "OK nha",
    "tags": "ok đồng ý"
   },
   {
    "id": "chu/tuyetvoi",
    "name": "Tuyệt vời",
    "tags": "tuyệt vời giỏi"
   },
   {
    "id": "chu/hihi",
    "name": "Hihi",
    "tags": "cười hihi"
   },
   {
    "id": "chu/doixiu",
    "name": "Đợi xíu",
    "tags": "đợi chờ"
   },
   {
    "id": "chu/xinloi",
    "name": "Xin lỗi",
    "tags": "xin lỗi sorry"
   },
   {
    "id": "chu/chucmung",
    "name": "Chúc mừng",
    "tags": "chúc mừng congrats"
   },
   {
    "id": "chu/yeu",
    "name": "Yêu lắm",
    "tags": "yêu thương love"
   },
   {
    "id": "chu/ban",
    "name": "Đang bận",
    "tags": "bận busy"
   },
   {
    "id": "chu/ngungon",
    "name": "Ngủ ngon",
    "tags": "ngủ ngon good night"
   },
   {
    "id": "chu/coLen",
    "name": "Cố lên",
    "tags": "cố lên fighting"
   }
  ]
 },
 {
  "id": "meo",
  "name": "Mèo Mập",
  "items": [
   {
    "id": "meo/hi",
    "name": "Mèo chào",
    "tags": "mèo chào hi"
   },
   {
    "id": "meo/love",
    "name": "Mèo yêu",
    "tags": "mèo yêu tim"
   },
   {
    "id": "meo/haha",
    "name": "Mèo cười",
    "tags": "mèo cười haha"
   },
   {
    "id": "meo/wow",
    "name": "Mèo sốc",
    "tags": "mèo sốc wow"
   },
   {
    "id": "meo/sad",
    "name": "Mèo khóc",
    "tags": "mèo buồn khóc"
   },
   {
    "id": "meo/angry",
    "name": "Mèo giận",
    "tags": "mèo giận"
   },
   {
    "id": "meo/sleep",
    "name": "Mèo ngủ",
    "tags": "mèo ngủ"
   },
   {
    "id": "meo/ok",
    "name": "Mèo OK",
    "tags": "mèo ok"
   }
  ]
 }
];
export const stickerUrl = (id) => 'stickers/' + id + '.svg';
