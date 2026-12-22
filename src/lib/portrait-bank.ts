import aasimarWomanImg from '../assets/images/portrait_aasimar_woman.jpg';
import archlichImg from '../assets/images/portrait_archlich.jpg';
import bansheeImg from '../assets/images/portrait_banshee.jpg';
import beastImg from '../assets/images/portrait_beast_1797967244338.jpg';
import bruteImg from '../assets/images/portrait_brute_1797967240861.jpg';
import clericImg from '../assets/images/portrait_cleric_1797967267803.jpg';
import constructImg from '../assets/images/portrait_construct_1797967265872.jpg';
import deathKnightImg from '../assets/images/portrait_death_knight.jpg';
import dracolichImg from '../assets/images/portrait_dracolich.jpg';
import dragonImg from '../assets/images/portrait_dragon_1797967243332.jpg';
import dragonbornManImg from '../assets/images/portrait_dragonborn_man.jpg';
import dragonbornWomanImg from '../assets/images/portrait_dragonborn_woman.jpg';
import drowWomanImg from '../assets/images/portrait_drow_woman.jpg';
import dwarfManImg from '../assets/images/portrait_dwarf_man.jpg';
import dwarfWomanImg from '../assets/images/portrait_dwarf_woman.jpg';
import elfManImg from '../assets/images/portrait_elf_man.jpg';
import elfWomanImg from '../assets/images/portrait_elf_woman.jpg';
import fiendImg from '../assets/images/portrait_fiend_1797967243522.jpg';
import flameskullImg from '../assets/images/portrait_flameskull.jpg';
import fleshGolemImg from '../assets/images/portrait_flesh_golem.jpg';
import ghoulImg from '../assets/images/portrait_ghoul.jpg';
import gnomeManImg from '../assets/images/portrait_gnome_man.jpg';
import goblinImg from '../assets/images/portrait_goblin_1797967242111.jpg';
import halflingWomanImg from '../assets/images/portrait_halfling_woman.jpg';
import halforcManImg from '../assets/images/portrait_halforc_man.jpg';
import halforcWomanImg from '../assets/images/portrait_halforc_woman.jpg';
import humanManImg from '../assets/images/portrait_human_man.jpg';
import humanWomanImg from '../assets/images/portrait_human_woman.jpg';
import knightImg from '../assets/images/portrait_knight_1797967267961.jpg';
import mageImg from '../assets/images/portrait_mage_1797967267327.jpg';
import mummyLordImg from '../assets/images/portrait_mummy_lord.jpg';
import necromancerImg from '../assets/images/portrait_necromancer.jpg';
import nobleImg from '../assets/images/portrait_noble_1797967269411.jpg';
import revenantImg from '../assets/images/portrait_revenant.jpg';
import rogueImg from '../assets/images/portrait_rogue_1797967268899.jpg';
import skeletonWarriorImg from '../assets/images/portrait_skeleton_warrior.jpg';
import tieflingManImg from '../assets/images/portrait_tiefling_man.jpg';
import tieflingWomanImg from '../assets/images/portrait_tiefling_woman.jpg';
import undeadImg from '../assets/images/portrait_undead_1797967240878.jpg';
import vampireCountessImg from '../assets/images/portrait_vampire_countess.jpg';
import vampireLordImg from '../assets/images/portrait_vampire_lord.jpg';
import vampireSpawnImg from '../assets/images/portrait_vampire_spawn.jpg';
import wraithImg from '../assets/images/portrait_wraith.jpg';
import zombieImg from '../assets/images/portrait_zombie.jpg';

export type PortraitCategory = 'monster' | 'undead' | 'character' | 'ancestry';

export interface PortraitBankEntry {
  id: string;
  key: string;
  label: string;
  shortLabel: string;
  category: PortraitCategory;
  url: string;
  subtitle: string;
}

export const PORTRAIT_BANK: readonly PortraitBankEntry[] = [
  // Monsters (6)
  {
    id: 'bank:goblin',
    key: 'goblin',
    label: 'Goblin Raider',
    shortLabel: 'Goblin',
    category: 'monster',
    url: goblinImg,
    subtitle: 'Goblinoids, kobolds & skirmishers',
  },
  {
    id: 'bank:brute',
    key: 'brute',
    label: 'Marauder Brute',
    shortLabel: 'Brute',
    category: 'monster',
    url: bruteImg,
    subtitle: 'Bugbears, ogres, trolls & giants',
  },
  {
    id: 'bank:dragon',
    key: 'dragon',
    label: 'Cinder Wyrm',
    shortLabel: 'Dragon',
    category: 'monster',
    url: dragonImg,
    subtitle: 'Dragons, wyverns & drakes',
  },
  {
    id: 'bank:beast',
    key: 'beast',
    label: 'Dire Stalker',
    shortLabel: 'Beast',
    category: 'monster',
    url: beastImg,
    subtitle: 'Beasts, owlbears & monstrosities',
  },
  {
    id: 'bank:fiend',
    key: 'fiend',
    label: 'Abyssal Fiend',
    shortLabel: 'Fiend',
    category: 'monster',
    url: fiendImg,
    subtitle: 'Demons, devils & aberrations',
  },
  {
    id: 'bank:construct',
    key: 'construct',
    label: 'Runic Golem',
    shortLabel: 'Golem',
    category: 'monster',
    url: constructImg,
    subtitle: 'Constructs, golems & elementals',
  },

  // Undead Monsters (17)
  {
    id: 'bank:undead',
    key: 'undead',
    label: 'Risen Sovereign',
    shortLabel: 'Risen',
    category: 'undead',
    url: undeadImg,
    subtitle: 'Undead lords, barrow kings & dread rulers',
  },
  {
    id: 'bank:skeleton-warrior',
    key: 'skeleton-warrior',
    label: 'Skeletal Warrior',
    shortLabel: 'Skeleton',
    category: 'undead',
    url: skeletonWarriorImg,
    subtitle: 'Skeletons, bone guards & risen soldiers',
  },
  {
    id: 'bank:death-knight',
    key: 'death-knight',
    label: 'Death Knight',
    shortLabel: 'Death Knt',
    category: 'undead',
    url: deathKnightImg,
    subtitle: 'Death knights, dread champions & oathbreakers',
  },
  {
    id: 'bank:zombie',
    key: 'zombie',
    label: 'Rotting Zombie',
    shortLabel: 'Zombie',
    category: 'undead',
    url: zombieImg,
    subtitle: 'Zombies, shamblers & plague corpses',
  },
  {
    id: 'bank:ghoul',
    key: 'ghoul',
    label: 'Crypt Ghoul',
    shortLabel: 'Ghoul',
    category: 'undead',
    url: ghoulImg,
    subtitle: 'Ghouls, ghasts & tomb scavengers',
  },
  {
    id: 'bank:vampire-lord',
    key: 'vampire-lord',
    label: 'Vampire Lord',
    shortLabel: 'Vamp · M',
    category: 'undead',
    url: vampireLordImg,
    subtitle: 'Vampire lords, counts & blood nobles',
  },
  {
    id: 'bank:vampire-countess',
    key: 'vampire-countess',
    label: 'Vampire Countess',
    shortLabel: 'Vamp · F',
    category: 'undead',
    url: vampireCountessImg,
    subtitle: 'Vampire countesses, brides & crimson ladies',
  },
  {
    id: 'bank:vampire-spawn',
    key: 'vampire-spawn',
    label: 'Nosferatu Spawn',
    shortLabel: 'Spawn',
    category: 'undead',
    url: vampireSpawnImg,
    subtitle: 'Vampire spawn, nosferatu & night stalkers',
  },
  {
    id: 'bank:revenant',
    key: 'revenant',
    label: 'Blood Revenant',
    shortLabel: 'Revenant',
    category: 'undead',
    url: revenantImg,
    subtitle: 'Revenants, wights & vengeful fallen',
  },
  {
    id: 'bank:archlich',
    key: 'archlich',
    label: 'Archlich',
    shortLabel: 'Lich',
    category: 'undead',
    url: archlichImg,
    subtitle: 'Liches, archliches & phylactery mages',
  },
  {
    id: 'bank:wraith',
    key: 'wraith',
    label: 'Shadow Wraith',
    shortLabel: 'Wraith',
    category: 'undead',
    url: wraithImg,
    subtitle: 'Wraiths, specters, shadows & reapers',
  },
  {
    id: 'bank:banshee',
    key: 'banshee',
    label: 'Weeping Banshee',
    shortLabel: 'Banshee',
    category: 'undead',
    url: bansheeImg,
    subtitle: 'Banshees, ghosts, apparitions & spirits',
  },
  {
    id: 'bank:flameskull',
    key: 'flameskull',
    label: 'Flameskull',
    shortLabel: 'Skull',
    category: 'undead',
    url: flameskullImg,
    subtitle: 'Flameskulls, demiliches & floating skulls',
  },
  {
    id: 'bank:mummy-lord',
    key: 'mummy-lord',
    label: 'Mummy Lord',
    shortLabel: 'Mummy',
    category: 'undead',
    url: mummyLordImg,
    subtitle: 'Mummies, mummy lords & tomb pharaohs',
  },
  {
    id: 'bank:flesh-golem',
    key: 'flesh-golem',
    label: 'Flesh Golem',
    shortLabel: 'Flesh Glm',
    category: 'undead',
    url: fleshGolemImg,
    subtitle: 'Flesh golems, stitched abominations & brutes',
  },
  {
    id: 'bank:necromancer',
    key: 'necromancer',
    label: 'Necromancer',
    shortLabel: 'Necro',
    category: 'undead',
    url: necromancerImg,
    subtitle: 'Necromancers, death priests & grave cultists',
  },
  {
    id: 'bank:dracolich',
    key: 'dracolich',
    label: 'Dracolich',
    shortLabel: 'Dracolich',
    category: 'undead',
    url: dracolichImg,
    subtitle: 'Dracoliches, skeletal dragons & bone wyrms',
  },

  // Ancestries — diverse races & gender pairings (16)
  {
    id: 'bank:elf-woman',
    key: 'elf-woman',
    label: 'High Elf (Woman)',
    shortLabel: 'Elf · F',
    category: 'ancestry',
    url: elfWomanImg,
    subtitle: 'High elf arcanist, noble or blade-dancer',
  },
  {
    id: 'bank:elf-man',
    key: 'elf-man',
    label: 'Wood Elf (Man)',
    shortLabel: 'Elf · M',
    category: 'ancestry',
    url: elfManImg,
    subtitle: 'Wood elf ranger, scout or warden',
  },
  {
    id: 'bank:drow-woman',
    key: 'drow-woman',
    label: 'Drow (Woman)',
    shortLabel: 'Drow · F',
    category: 'ancestry',
    url: drowWomanImg,
    subtitle: 'Dark elf matron, shadowmage or assassin',
  },
  {
    id: 'bank:dwarf-man',
    key: 'dwarf-man',
    label: 'Mountain Dwarf (Man)',
    shortLabel: 'Dwarf · M',
    category: 'ancestry',
    url: dwarfManImg,
    subtitle: 'Dwarven forge-guard, fighter or runesmith',
  },
  {
    id: 'bank:dwarf-woman',
    key: 'dwarf-woman',
    label: 'Shield Dwarf (Woman)',
    shortLabel: 'Dwarf · F',
    category: 'ancestry',
    url: dwarfWomanImg,
    subtitle: 'Dwarven shieldmaiden, cleric or champion',
  },
  {
    id: 'bank:tiefling-woman',
    key: 'tiefling-woman',
    label: 'Tiefling (Woman)',
    shortLabel: 'Tiefling · F',
    category: 'ancestry',
    url: tieflingWomanImg,
    subtitle: 'Crimson tiefling sorcerer, warlock or bard',
  },
  {
    id: 'bank:tiefling-man',
    key: 'tiefling-man',
    label: 'Tiefling (Man)',
    shortLabel: 'Tiefling · M',
    category: 'ancestry',
    url: tieflingManImg,
    subtitle: 'Dusky tiefling hexblade, rogue or occultist',
  },
  {
    id: 'bank:dragonborn-man',
    key: 'dragonborn-man',
    label: 'Dragonborn (Man)',
    shortLabel: 'Dragon · M',
    category: 'ancestry',
    url: dragonbornManImg,
    subtitle: 'Bronze dragonborn paladin, warrior or general',
  },
  {
    id: 'bank:dragonborn-woman',
    key: 'dragonborn-woman',
    label: 'Dragonborn (Woman)',
    shortLabel: 'Dragon · F',
    category: 'ancestry',
    url: dragonbornWomanImg,
    subtitle: 'Sapphire dragonborn sorcerer, mage or herald',
  },
  {
    id: 'bank:halforc-woman',
    key: 'halforc-woman',
    label: 'Half-Orc (Woman)',
    shortLabel: 'Orc · F',
    category: 'ancestry',
    url: halforcWomanImg,
    subtitle: 'Half-orc vanguard, barbarian or war-chief',
  },
  {
    id: 'bank:halforc-man',
    key: 'halforc-man',
    label: 'Half-Orc (Man)',
    shortLabel: 'Orc · M',
    category: 'ancestry',
    url: halforcManImg,
    subtitle: 'Half-orc veteran, mercenary or berserker',
  },
  {
    id: 'bank:halfling-woman',
    key: 'halfling-woman',
    label: 'Halfling (Woman)',
    shortLabel: 'Halfling',
    category: 'ancestry',
    url: halflingWomanImg,
    subtitle: 'Halfling rogue, burglar, traveler or innkeeper',
  },
  {
    id: 'bank:gnome-man',
    key: 'gnome-man',
    label: 'Forest Gnome (Man)',
    shortLabel: 'Gnome',
    category: 'ancestry',
    url: gnomeManImg,
    subtitle: 'Gnome artificer, tinker, alchemist or wizard',
  },
  {
    id: 'bank:aasimar-woman',
    key: 'aasimar-woman',
    label: 'Aasimar (Woman)',
    shortLabel: 'Aasimar',
    category: 'ancestry',
    url: aasimarWomanImg,
    subtitle: 'Aasimar paladin, celestial oracle or radiant cleric',
  },
  {
    id: 'bank:human-woman',
    key: 'human-woman',
    label: 'Human Knight (Woman)',
    shortLabel: 'Human · F',
    category: 'ancestry',
    url: humanWomanImg,
    subtitle: 'Human warrior, captain, templar or champion',
  },
  {
    id: 'bank:human-man',
    key: 'human-man',
    label: 'Human Bard (Man)',
    shortLabel: 'Human · M',
    category: 'ancestry',
    url: humanManImg,
    subtitle: 'Human bard, swashbuckler, courtier or envoy',
  },

  // Classic Role Archetypes (5)
  {
    id: 'bank:mage',
    key: 'mage',
    label: 'Arcane Weaver',
    shortLabel: 'Mage',
    category: 'character',
    url: mageImg,
    subtitle: 'Wizards, warlocks & cultists',
  },
  {
    id: 'bank:knight',
    key: 'knight',
    label: 'Iron Vanguard',
    shortLabel: 'Knight',
    category: 'character',
    url: knightImg,
    subtitle: 'Fighters, paladins & guards',
  },
  {
    id: 'bank:rogue',
    key: 'rogue',
    label: 'Shadow Scout',
    shortLabel: 'Rogue',
    category: 'character',
    url: rogueImg,
    subtitle: 'Rogues, rangers & archers',
  },
  {
    id: 'bank:cleric',
    key: 'cleric',
    label: 'Grove Warden',
    shortLabel: 'Cleric',
    category: 'character',
    url: clericImg,
    subtitle: 'Clerics, druids, fey & healers',
  },
  {
    id: 'bank:noble',
    key: 'noble',
    label: 'Guild Captain',
    shortLabel: 'Noble',
    category: 'character',
    url: nobleImg,
    subtitle: 'Nobles, merchants & captains',
  },
] as const;

const BANK_BY_ID = new Map<string, PortraitBankEntry>(
  PORTRAIT_BANK.map((entry) => [entry.id, entry]),
);

const MONSTER_FALLBACKS = [
  'bank:goblin',
  'bank:brute',
  'bank:beast',
  'bank:undead',
  'bank:fiend',
  'bank:construct',
  'bank:dragon',
  'bank:skeleton-warrior',
  'bank:wraith',
  'bank:mage',
] as const;

const HERO_FALLBACKS = [
  'bank:knight',
  'bank:human-woman',
  'bank:elf-woman',
  'bank:dwarf-man',
  'bank:tiefling-woman',
  'bank:dragonborn-man',
  'bank:halforc-woman',
  'bank:halfling-woman',
  'bank:rogue',
  'bank:cleric',
  'bank:mage',
  'bank:human-man',
] as const;

const NPC_FALLBACKS = [
  'bank:noble',
  'bank:human-man',
  'bank:human-woman',
  'bank:dwarf-woman',
  'bank:elf-man',
  'bank:halfling-woman',
  'bank:gnome-man',
  'bank:tiefling-man',
  'bank:knight',
  'bank:cleric',
] as const;

export function isBankPortraitId(id: string | undefined): boolean {
  return Boolean(id && id.startsWith('bank:'));
}

export function bankPortraitUrl(id: string | undefined): string | undefined {
  if (!id || !id.startsWith('bank:')) return undefined;
  return BANK_BY_ID.get(id)?.url;
}

export function bankPortraitEntry(
  id: string | undefined,
): PortraitBankEntry | undefined {
  if (!id) return undefined;
  return BANK_BY_ID.get(id);
}

export interface PortraitHint {
  name?: string;
  type?: string;
  charClass?: string;
  role?: string;
  tags?: string[];
  kind?: 'pc' | 'npc' | 'monster';
}

interface MatchRule {
  id: string;
  pattern: RegExp;
}

const FEMALE_HINT =
  /\b(female|woman|lady|queen|duchess|countess|bride|priestess|matron|shieldmaiden|maiden|sorceress|enchantress|huntress|empress|baroness|mother|sister|she|her)\b/i;

const MALE_HINT =
  /\b(male|man|lord|king|duke|count|baron|father|brother|sir|prince|he|him)\b/i;

function matchUndeadPortrait(haystack: string): string | undefined {
  if (/\b(dracolich|skeletal dragon|undead dragon|bone dragon)\b/i.test(haystack)) {
    return 'bank:dracolich';
  }
  if (/\b(flameskull|flame skull|demilich)\b/i.test(haystack)) {
    return 'bank:flameskull';
  }
  if (/\b(death knight|dread knight|graveknight|grave knight|oathbreaker)\b/i.test(haystack)) {
    return 'bank:death-knight';
  }
  if (/\b(flesh golem|stitched|patchwork abomination)\b/i.test(haystack)) {
    return 'bank:flesh-golem';
  }
  if (/\b(vampire spawn|nosferatu|dhampir|strigoi)\b/i.test(haystack)) {
    return 'bank:vampire-spawn';
  }
  if (/\b(vampire|vampiric)\b/i.test(haystack)) {
    return FEMALE_HINT.test(haystack)
      ? 'bank:vampire-countess'
      : 'bank:vampire-lord';
  }
  if (/\b(archlich|lich)\b/i.test(haystack)) {
    return 'bank:archlich';
  }
  if (/\b(banshee|ghost|phantom|apparition|poltergeist)\b/i.test(haystack)) {
    return 'bank:banshee';
  }
  if (/\b(wraith|specter|spectre|shadow|shade|allip|nightwalker|dread wraith|reaper)\b/i.test(haystack)) {
    return 'bank:wraith';
  }
  if (/\b(mummy|mummified|pharaoh)\b/i.test(haystack)) {
    return 'bank:mummy-lord';
  }
  if (/\b(necromancer|death priest|deathlock|grave cleric)\b/i.test(haystack)) {
    return 'bank:necromancer';
  }
  if (/\b(revenant|wight|bodak|death tyrant|barrow)\b/i.test(haystack)) {
    return 'bank:revenant';
  }
  if (/\b(ghoul|ghast|lacedon)\b/i.test(haystack)) {
    return 'bank:ghoul';
  }
  if (/\b(zombie|shambler|plaguebearer|risen corpse)\b/i.test(haystack)) {
    return 'bank:zombie';
  }
  if (/\b(skeleton|skeletal|boneclaw|boneless|bone knight)\b/i.test(haystack)) {
    return 'bank:skeleton-warrior';
  }
  return undefined;
}

function matchAncestryPortrait(haystack: string): string | undefined {
  const isFemale = FEMALE_HINT.test(haystack);
  const isMale = MALE_HINT.test(haystack);

  if (/\b(drow|dark elf|underdark elf)\b/i.test(haystack)) {
    return 'bank:drow-woman';
  }
  if (/\b(aasimar|celestial|angel|deva|planetar|solar)\b/i.test(haystack)) {
    return 'bank:aasimar-woman';
  }
  if (/\b(dragonborn)\b/i.test(haystack)) {
    if (
      isFemale ||
      /\b(sorcerer|wizard|mage|warlock|sapphire|blue|silver)\b/i.test(haystack)
    ) {
      return 'bank:dragonborn-woman';
    }
    return 'bank:dragonborn-man';
  }
  if (/\b(tiefling)\b/i.test(haystack)) {
    if (isMale || /\b(warlock|hexblade|rogue|assassin|violet)\b/i.test(haystack)) {
      return 'bank:tiefling-man';
    }
    return 'bank:tiefling-woman';
  }
  if (/\b(half-?orc|orog)\b/i.test(haystack)) {
    return isFemale ? 'bank:halforc-woman' : 'bank:halforc-man';
  }
  if (
    /\b(dwarf|dwarven|duergar|hill dwarf|mountain dwarf|shield dwarf)\b/i.test(
      haystack,
    )
  ) {
    return isFemale ? 'bank:dwarf-woman' : 'bank:dwarf-man';
  }
  if (/\b(wood elf|wild elf)\b/i.test(haystack)) {
    return isFemale ? 'bank:elf-woman' : 'bank:elf-man';
  }
  if (/\b(high elf|sun elf|moon elf|eladrin|elf|elven|half-?elf)\b/i.test(haystack)) {
    if (isMale || /\b(ranger|scout|archer|hunter)\b/i.test(haystack)) {
      return 'bank:elf-man';
    }
    return 'bank:elf-woman';
  }
  if (/\b(halfling|hobbit|lightfoot|stout|ghostwise)\b/i.test(haystack)) {
    return 'bank:halfling-woman';
  }
  if (/\b(gnome|gnomish|svirfneblin|artificer|tinker|inventor)\b/i.test(haystack)) {
    return 'bank:gnome-man';
  }
  if (/\b(human)\b/i.test(haystack)) {
    if (isFemale) return 'bank:human-woman';
    if (isMale) return 'bank:human-man';
  }
  return undefined;
}

const MATCH_RULES: readonly MatchRule[] = [
  // Specific iconic monster lineages first (before broad humanoid/goblinoid fallbacks)
  {
    id: 'bank:brute',
    pattern:
      /\b(bugbear|orc|ogre|troll|giant|ettin|cyclops|minotaur|goliath|barbarian|berserker|brute|thug|oni|hill giant|frost giant|fire giant|stone giant|yeti|gnoll fang)\b/i,
  },
  {
    id: 'bank:goblin',
    pattern:
      /\b(goblin|goblinoid|hobgoblin|kobold|gremlin|gnoll|imp|boggard|skulk|sahuagin|lizardfolk|troglodyte|bullywug|kenku|kua-toa|kuo-toa|xvart|nilbog)\b/i,
  },
  {
    id: 'bank:dragon',
    pattern:
      /\b(dragon|wyvern|drake|wyrm|wyrmling|hydra|basilisk|cockatrice|chimera|manticore|behir|pseudodragon|tarrasque|jabberwock)\b/i,
  },
  {
    id: 'bank:undead',
    pattern: /\b(undead)\b/i,
  },
  {
    id: 'bank:fiend',
    pattern:
      /\b(fiend|demon|devil|balor|pit fiend|succubus|incubus|quasit|hell hound|nightmare|cambion|rakshasa|yugoloth|dretch|vrock|hezrou|glabrezu|marilith|erinyes|barbed devil|bearded devil|bone devil|chain devil|horned devil|aberration|mind flayer|illithid|beholder|aboleth|slaad|mimic|gibbering|otyugh|chuul|cloaker|intellect devourer|nothic|daemon)\b/i,
  },
  {
    id: 'bank:construct',
    pattern:
      /\b(construct|golem|animated|gargoyle|elemental|guardian|shield guardian|homunculus|modron|helmed horror|clockwork|automaton|warforged|marut|inevitable|effigy|iron cobra|living armor|living statue|stone cursed|cadaver collector|mephit|salamander|azer|xorn|djinni|efreeti|dao|marid)\b/i,
  },
  {
    id: 'bank:beast',
    pattern:
      /\b(beast|monstrosity|wolf|worg|dire|bear|owlbear|spider|ettercap|boar|lion|tiger|panther|rat|bat|ape|gorilla|hawk|eagle|owl|shark|snake|serpent|viper|scorpion|griffon|hippogriff|pegasus|bulette|displacer|harpy|stirge|ankheg|rust monster|ooze|gelatinous|ochre jelly|black pudding|plant|shambling mound|treant|blight|myconid|swarm|ankylosaurus|tyrannosaurus|dinosaur|crocodile|frog|toad|crab|octopus|kraken|roc|remorhaz|purple worm|umber hulk|roper|darkmantle|piercer|carrion crawler|phase spider|winter wolf|hellhound)\b/i,
  },
  {
    id: 'bank:human-man',
    pattern: /\b(bard|minstrel|troubadour|swashbuckler|performer|skald)\b/i,
  },
  {
    id: 'bank:mage',
    pattern:
      /\b(wizard|warlock|sorcerer|mage|archmage|cultist|cult|acolyte|witch|hag|conjurer|evoker|illusionist|enchanter|abjurer|diviner|transmuter|arcanist|magus|psychic|occultist|mystic|spellcaster|summoner|chronurgist|bladesinger)\b/i,
  },
  {
    id: 'bank:cleric',
    pattern:
      /\b(cleric|druid|monk|priest|priestess|healer|herbalist|apothecary|fey|dryad|satyr|pixie|sprite|unicorn|couatl|oracle|alchemist|medic|shaman|warden|paladin of ancients|hospitaller)\b/i,
  },
  {
    id: 'bank:rogue',
    pattern:
      /\b(rogue|ranger|assassin|scout|archer|spy|bandit|pirate|buccaneer|cutthroat|thief|marksman|sniper|hunter|tracker|stalker|skirmisher|highwayman|smuggler|infiltrator|investigator)\b/i,
  },
  {
    id: 'bank:knight',
    pattern:
      /\b(fighter|paladin|knight|guard|soldier|veteran|champion|gladiator|mercenary|cavalier|templar|crusader|pikeman|swordsman|duelist|marshal|warden|sentinel|legionnaire|samurai|vanguard|warrior)\b/i,
  },
  {
    id: 'bank:noble',
    pattern:
      /\b(noble|merchant|commoner|innkeeper|bartender|tavern|captain|watch|king|queen|lord|lady|duke|duchess|baron|mayor|guild|shopkeeper|villager|scholar|sage|diplomat|courtier|blacksmith|artisan|smith|scribe|librarian|banker|magistrate|steward|emissary)\b/i,
  },
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministically picks a curated headshot from the built-in Portrait Bank
 * based on undead species, ancestry, gender hints, creature name, type, class,
 * role, or tags.
 */
export function autoAssignPortraitId(hint: PortraitHint): string {
  const haystack = [
    hint.name ?? '',
    hint.charClass ?? '',
    hint.role ?? '',
    hint.type ?? '',
    ...(hint.tags ?? []),
  ]
    .join(' ')
    .trim();

  if (haystack) {
    const undeadMatch = matchUndeadPortrait(haystack);
    if (undeadMatch) return undeadMatch;

    const ancestryMatch = matchAncestryPortrait(haystack);
    if (ancestryMatch) return ancestryMatch;

    for (const rule of MATCH_RULES) {
      if (rule.pattern.test(haystack)) {
        if (rule.id === 'bank:knight' && FEMALE_HINT.test(haystack)) {
          return 'bank:human-woman';
        }
        return rule.id;
      }
    }
  }

  const seed = (hint.name || hint.type || hint.charClass || 'creature')
    .toLowerCase()
    .replace(/\s+\d+$/, '')
    .replace(/\s+[a-z]$/i, '')
    .trim();

  const pool =
    hint.kind === 'pc'
      ? HERO_FALLBACKS
      : hint.kind === 'npc'
        ? NPC_FALLBACKS
        : MONSTER_FALLBACKS;

  return pool[hashString(seed) % pool.length]!;
}
