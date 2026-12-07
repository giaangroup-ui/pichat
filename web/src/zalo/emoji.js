// Emoji unicode theo nhóm + từ khoá tiếng Việt để tìm
export const EMOJI_CATS = [
  ['smile', 'Mặt cười', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾'],
  ['hand', 'Cử chỉ', '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 💪 🦾 🧠 👀 👁️ 👄 💋 🙋 🙆 🙅 🤷 🤦 🙇 💁'],
  ['heart', 'Trái tim', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💌 💯 💢 💥 💫 💦 💨 🔥 ✨ ⭐ 🌟'],
  ['nature', 'Động vật & thiên nhiên', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🐙 🐠 🐬 🐳 🦈 🐊 🐘 🦒 🐄 🐓 🌵 🌲 🌳 🌴 🌱 🌿 🍀 🍁 🍂 🌷 🌹 🥀 🌺 🌸 🌼 🌻 🌞 🌝 🌚 🌙 ☀️ ⛅ 🌧️ ⛈️ 🌈 ❄️ ☃️ 🌊'],
  ['food', 'Đồ ăn', '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🌽 🌶️ 🥕 🥔 🍠 🥐 🍞 🥖 🧀 🥚 🍳 🥞 🥓 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍚 🍙 🍘 🍥 🥮 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 ☕ 🍵 🧋 🥤 🍺 🍻 🥂 🍷 🍹'],
  ['activity', 'Hoạt động', '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏓 🏸 🥅 ⛳ 🏹 🎣 🥊 🥋 🎽 🛹 ⛸️ 🎿 🏋️ 🤸 🚴 🏊 🧘 🏆 🥇 🥈 🥉 🏅 🎖️ 🎗️ 🎫 🎟️ 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎲 🎯 🎳 🎮 🧩 🎉 🎊 🎈 🎁 🧧 🏮'],
  ['travel', 'Du lịch & địa điểm', '🚗 🚕 🚙 🚌 🏎️ 🚓 🚑 🚒 🚚 🚛 🚜 🛵 🏍️ 🚲 🛴 🚨 🚆 🚇 ✈️ 🛫 🛬 🚀 🚁 ⛵ 🚤 🚢 ⚓ 🚧 ⛽ 🗺️ 🗽 🗼 🏰 🏯 🏟️ 🎡 🎢 ⛲ 🏖️ 🏝️ ⛰️ 🏔️ 🏕️ 🏠 🏡 🏘️ 🏗️ 🏢 🏬 🏣 🏥 🏦 🏨 🏪 🏫 ⛪ 🕌 🛕'],
  ['object', 'Đồ vật', '⌚ 📱 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💾 💿 📷 📸 📹 🎥 📞 ☎️ 📺 📻 ⏰ ⏳ 🔋 🔌 💡 🔦 🕯️ 💸 💵 💰 💳 💎 ⚖️ 🔧 🔨 ⚒️ 🛠️ ⛏️ 🔩 ⚙️ 🧱 📐 📏 ✂️ 📌 📍 📎 🖇️ 📝 ✏️ 🖊️ 🖌️ 📒 📕 📗 📘 📙 📚 📖 🔖 📦 📫 📬 📮 🗳️ 📅 📆 🗓️ 📇 📈 📉 📊 📋 🗂️ 🗃️ 🔒 🔓 🔑 🗝️ 🧰 🧲 💊 🩺 🛏️ 🛋️ 🪑 🚪 🧹 🧺 🧻 🛒 🎀'],
  ['symbol', 'Biểu tượng', '✅ ☑️ ✔️ ❌ ❎ ➕ ➖ ➗ ✖️ ❓ ❔ ❗ ❕ ‼️ ⁉️ 💤 🆗 🆕 🆒 🆓 🆙 🔝 🔜 🔙 🔛 ♻️ ⚠️ 🚫 ⛔ 📵 🔞 ☢️ ☣️ ⬆️ ↗️ ➡️ ↘️ ⬇️ ↙️ ⬅️ ↖️ ↕️ ↔️ 🔄 🔃 🎵 🎶 ➰ ➿ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 🟪 ⬛ ⬜ 🔶 🔷 🔸 🔹 🔺 🔻 💠 🔘 🏁 🚩 🇻🇳'],
].map(([id, name, s]) => ({ id, name, list: s.split(' ') }));

const KW = {
  'cười vui haha hihi': '😀 😃 😄 😁 😆 😂 🤣 😊 😹', 'yêu thương tim love': '❤️ 😍 🥰 😘 💕 💖 💗 😻', 'buồn khóc': '😢 😭 😞 😔 🥺 😿 💔',
  'giận tức': '😡 😠 🤬 😤 👿', 'ngạc nhiên wow sốc': '😮 😲 😯 😱 🙀 🤯', 'ok đồng ý like được': '👍 👌 🆗 ✅ ✔️', 'không từ chối': '👎 ❌ 🙅 🚫',
  'cảm ơn thanks cầu xin': '🙏 🤝 💐', 'chào bye vẫy': '👋 🙋', 'vỗ tay hoan hô': '👏 🙌 🎉 🎊', 'ngủ mệt': '😴 💤 🥱 😪', 'suy nghĩ': '🤔 🧐 💭',
  'tiền giàu': '💰 💵 💸 🤑 💎', 'nhà xây dựng kiến trúc': '🏠 🏡 🏗️ 🏢 📐 📏 🧱', 'cà phê uống': '☕ 🧋 🍵 🍺 🥂', 'ăn cơm phở bún': '🍜 🍲 🍚 🍛 🍝 🥢',
  'sinh nhật bánh quà': '🎂 🍰 🎁 🎈 🥳', 'lửa nóng hot': '🔥 🥵 🌶️', 'lạnh': '🥶 ❄️ ☃️', 'mưa nắng thời tiết': '☀️ 🌧️ ⛅ 🌈 ⛈️', 'việt nam cờ': '🇻🇳 🚩',
  'điện thoại gọi': '📞 ☎️ 📱', 'máy tính': '💻 🖥️ ⌨️', 'giờ hẹn lịch': '⏰ 📅 🗓️ ⏳', 'mèo': '🐱 😺 😸 😻', 'chó': '🐶 🐕', 'hoa': '🌹 🌸 🌺 🌷 🌻 💐',
};
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
export function searchEmoji(q) {
  q = fold(q.trim()); if (!q) return [];
  const out = new Set();
  for (const [k, v] of Object.entries(KW)) if (fold(k).split(' ').some((w) => w.startsWith(q) || q.startsWith(w))) v.split(' ').forEach((e) => out.add(e));
  return [...out];
}
export { fold };
