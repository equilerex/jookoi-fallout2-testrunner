/* What an engine function is for, by its name. First match wins. */
const THEMES = [
  ["arrays & text", /array|^list_|string|substr|strlen|sprintf|regex|typeof|^atoi|^atof|^ord$|^chr|parse/i],
  ["math", /^(abs|sin|cos|tan|arctan|log|exponent|sqrt|ceil|floor|round|div|power|floor2)$|random|roll_dice|^pow/i],
  ["hooks & global scripts", /hook|global_script|game_loaded|set_self|available_global|^register_hook|sfall_func|sfall_ver|metarule_exist|opcode_exists|init_hook/i],
  ["dialog & messages", /gsay|giq|dialog|message|mstr|float_msg|display_msg|debug_msg|reply|option|talk|barter|^say|end_dialogue|start_gdialog/i],
  ["variables", /global_var|local_var|map_var|_gvar|_lvar|sfall_global|^fixed_param|external_var|script_overrides/i],
  ["combat", /combat|attack|damage|_dmg|weapon|ammo|hit|critical|burst|knockback|kill|explosion|called_shot|unwield|target/i],
  ["party & reputation", /party|reputation|_rep|karma|town_known|follower/i],
  ["inventory & items", /inven|item|obj_carry|carrying|caps|drug|wield|container|_mvtobj|_rmobj|_addobj|add_mult|rm_mult|obj_pid|proto|drop|pickup|money/i],
  ["stats, skills & perks", /stat|skill|perk|trait|level|exp_points|heal|poison|radiation|injure|do_check|success|critter_state|npc_stat|gender|is_iso/i],
  ["movement & animation", /anim|reg_anim|move|walk|run_to|rotat|facing|^anim_|frame|art_|fid|knockdown|jam/i],
  ["map, world & travel", /map|world|town|car|elevation|encounter|terminate|load_map|area|tile|distance|hex|path|block|light|weather|wm_|override_map/i],
  ["time & events", /time|timer|tick|event|month|day|year|^game_time|fade|rest|wait/i],
  ["objects & actors", /obj|critter|create|destroy|object|self|source|dude|pid|sid|door|lock|open|close|visib|outline|script/i],
  ["screen, sound & input", /window|print|draw|sound|sfx|play|movie|music|key|mouse|button|interface|palette|cursor|screen|shader|graphics|hrp|viewport|tap|input|image|show|^inc_/i],
  ["files & config", /ini|file|^fs_|dat|path|read|write|save|load|config/i],
];
function theme(name) {
  const found = THEMES.find(([, pattern]) => pattern.test(name));
  return found ? found[0] : "other";
}
if (typeof module === "object" && module.exports) module.exports = theme;
else globalThis.F2Theme = theme;
