// Who keeps the team alive: a team has sustain when a member heals or shields. The same rule marks "Sustainless" teams on the Genshin site.
// Danica counts as a teammate only: played on the field herself, her shield never forms. Xilonen does not count: her Burst, the part that
// heals, is not played in these teams.
const SUSTAIN = new Set([
  "alyosha", "baizhu", "bennett", "charlotte", "chevreuse", "danica", "diona", "escoffier", "iansan", "ineffa", "kokomi", "lanyan", "layla",
  "nicole", "qiqi", "sigewinne", "valeriy", "vodyanitsa", "xianyun", "yumemizukimizuki", "zhongli",
]);
export const hasSustain = (t) => t.members.some((m, i) => SUSTAIN.has(m.key) && !(m.key === "danica" && i === 0));
