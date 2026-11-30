using System.Text.RegularExpressions;

namespace AzureCTL;

sealed record Arg(string Key, string Label, string Default, string[]? Choices=null);
sealed record Operation(string Name, string[] Template, Arg[] Fields, string Description="", bool NeedsSelection=true)
{
    public override string ToString()=>Name;
    public string[] Expand(string selected,IReadOnlyDictionary<string,string> values)
    {
        var command=Template.Select(t=>t=="{id}"?selected:t.StartsWith('{')?values[t[1..^1]]:t).ToArray();
        // Adding a copy uses the selected instance's species, never its serial.
        if(command is ["pet","add",_,..])command[2]=((uint)(ulong.Parse(command[2],System.Globalization.CultureInfo.InvariantCulture)&0xffffffff)).ToString(System.Globalization.CultureInfo.InvariantCulture);
        if(command is ["pet","remove",_,"none"])return command[..3];
        if(command is ["pet","remove",_,var heir]&&(!ulong.TryParse(heir,out var guid)||guid==0))throw new InvalidOperationException("Choose an owned heir ID, or enter none.");
        return command;
    }
}
sealed record Section(string Name,string Subtitle,string Category,Operation[] Operations);

static class Commands
{
    public static bool IsAddMissingKibos(IReadOnlyList<string> command)=>command is ["pet","add-missing","max" or "--max"];
    /// Set Nature edits one slot, but the server's single-slot command only fills the next open slot. AzureCTL
    /// reads the Kibo's Natures first and sends the whole loadout with "genes" instead.
    public static bool IsSetNature(IReadOnlyList<string> command)=>command is ["pet","set",_,"gene",_,_];
    /// The "genes" command for a Set Nature edit, given the Kibo's "pet inspect" output.
    public static string[] NatureLoadout(IReadOnlyList<string> command,string inspect)
    {
        var current=new SortedDictionary<int,string>();
        foreach(Match m in Regex.Matches(inspect,@"gene slot (\d+): (\d+)"))if(m.Groups[2].Value!="0")current[int.Parse(m.Groups[1].Value)]=m.Groups[2].Value;
        var natures=current.Values.ToList();var slot=int.Parse(command[4]);var nature=command[5];
        if(nature=="0"){if(slot>natures.Count)throw new InvalidOperationException($"Nature slot {slot} is already empty.");natures.RemoveAt(slot-1);}
        else if(slot<=natures.Count)natures[slot-1]=nature;
        else natures.Add(nature);
        return ["pet","set",command[2],"genes",natures.Count==0?"none":string.Join(',',natures)];
    }
    /// The command Apply actually sends: Set Nature becomes the Kibo's whole loadout, everything else is unchanged.
    public static async Task<string[]> ResolveAsync(CtlClient client,uint player,string[] command)
    {
        if(!IsSetNature(command))return command;
        var current=await client.RunAsync(player,["pet","inspect",command[2]]);
        if(!current.Success)throw new IOException(current.Error.Length>0?current.Error:current.Output);
        if(!Regex.IsMatch(current.Output,@"gene slot \d+: \d+"))throw new IOException("Could not read this Kibo's Natures; nothing was changed.");
        return NatureLoadout(command,current.Output);
    }

    static Arg N(string key,string label,string initial)=>new(key,label,initial);
    static Arg C(string key,string label,string initial,params string[] values)=>new(key,label,initial,values);
    static Operation Op(string name,string template,string description,params Arg[] fields)=>new(name,template.Split(' '),fields,description);
    public static readonly Section[] Sections =
    [
        new("Characters","Levels, Ascension, Starbless, Tuning and skills.","hero",
        [
            Op("Max character","hero max {id}","Maxes the selected owned character within the official progression limits."),
            Op("Set level","hero set {id} level {value}","The current Ascension Level must support the chosen level.",N("value","CHARACTER LEVEL · 1–100","100")),
            Op("Set Ascension","hero set {id} talent {value}","Uses official Ascension Levels and their character-level prerequisites.",C("value","ASCENSION LEVEL","12",Enumerable.Range(1,12).Select(x=>x.ToString()).ToArray())),
            Op("Set Tuning","hero set {id} grade {value}","Sets the character's Tuning (duplicate) level, 0–6.",C("value","TUNING LEVEL","6",Enumerable.Range(0,7).Select(x=>x.ToString()).ToArray())),
            Op("Set all skills","hero set {id} skills {value}","Fixed passives keep their authored level; progression prerequisites still apply.",C("value","SKILL LEVEL","max",["max",..Enumerable.Range(1,12).Select(x=>x.ToString())])),
            Op("Set one skill","hero set {id} skill {slot} {value}","Use Inspect to see the selected character's real skill slots and caps.",C("slot","SKILL SLOT","1","1","2","3","4","5","6"),N("value","SKILL LEVEL","12")),
            Op("Set all Starbless","hero set {id} runes {value}","Applies to the current Ascension Level's authored Starbless slots.",C("value","STARBLESS","all","all","none")),
            Op("Set one Starbless","hero set {id} rune {slot} {value}","Sets one authored Starbless slot in the current Ascension Level.",C("slot","STARBLESS SLOT","1","1","2","3","4","5"),C("value","STATE","1","1","0")),
            Op("Set bond","hero set {id} favor {value} {exp}","Sets character bond using official levels and EXP limits.",N("value","BOND LEVEL · 0–10","10"),N("exp","BOND EXP","0")),
            Op("Set EXP","hero set {id} exp {value}","Sets EXP within the current character level.",N("value","CHARACTER EXP","0")),
            Op("Heal character","hero heal {id}","Restores the selected character's HP and energy."),
            Op("4★ T6 · 5★ T0","hero rarity-preset","All owned characters: 4-star Tuning 6; 5-star Tuning 0. Other rarities unchanged.") with {NeedsSelection=false},
        ]),
        new("Unlocking","Browse the character catalog and unlock a character.","heroes",
        [Op("Unlock character","hero unlock {id}","Adds the character if not already owned. Existing progression is retained.")]),
        new("Gear","Equipment enhancement, ★, quality and ownership.","gear",
        [
            Op("Max equipment","gear max {id}","Uses the selected equipment's official enhancement, ★ and quality limits."),
            Op("Set level","gear set {id} level {value}","Equipment caps depend on its configuration. Inspect shows the exact limit.",N("value","ENHANCEMENT LEVEL","15")),
            Op("Set ★","gear set {id} grade {value}","Uses the official ★ range for this item.",N("value","★ RANK","3")),
            Op("Set quality","gear set {id} quality {value}","Quality follows the JP equipment tables.",C("value","QUALITY ID","5","0","1","2","3","4","5")),
            Op("Equip","gear equip {id} {hero}","Transfers this item to the selected character's matching slot.",N("hero","CHARACTER ID","107002")),
            Op("Clone equipment","gear clone {id}","Creates another owned instance of this equipment."),
            Op("Lock equipment","gear lock {id} {value}","Sets the inventory lock.",C("value","LOCK","1","1","0")),
            Op("Unequip slot","gear unequip {hero} {slot}","Slots: 1 weapon, 2 coat, 3 pants, 4 earring, 5 ring.",N("hero","CHARACTER ID","107002"),C("slot","SLOT","all","all","1","2","3","4","5")) with {NeedsSelection=false},
            Op("Remove equipment","gear remove {id}","Removes an unequipped item from the active save."),
        ]),
        new("Create gear","Choose an equipment configuration from the official catalog.","gear-catalog",
        [Op("Create equipment","gear create {id} {value}","JP equipment has fixed attributes, with no random substat pool. Choose the configuration, then its enhancement level.",N("value","ENHANCEMENT LEVEL","1"))]),
        new("Anima","Anima levels, Ascension, Fusion and equipment.","soul",
        [
            Op("Max Anima","soul max {id}","Maxes this Anima within its official limits."),
            Op("Set level","soul set {id} level {value}","The current Ascension must support the chosen level.",N("value","ANIMA LEVEL","100")),
            Op("Set Ascension","soul set {id} rank {value}","Uses the selected Anima's official Ascension range.",N("value","ASCENSION","6")),
            Op("Set Fusion","soul set {id} stars {value}","Anima Fusion level, within its authored limit.",N("value","FUSION LEVEL","5")),
            Op("Equip Anima","soul equip {id} {hero}","Checks the character's role and the Anima's compatibility.",N("hero","CHARACTER ID","107002")),
            Op("Unequip Anima","soul unequip {hero}","Removes the character's currently equipped Anima.",N("hero","CHARACTER ID","107002")) with {NeedsSelection=false},
            Op("4★ F5 · 5★ F1","soul rarity-preset","All owned Anima: 4-star Fusion 5; 5-star Fusion 1. Level, Ascension and other rarities unchanged.") with {NeedsSelection=false},
        ]),
        new("Create Anima","Browse the official Anima catalog.","souls",
        [Op("Create Anima","soul create {id}","Adds the selected Anima configuration to this player's inventory.")]),
        new("Kibo","Owned Kibo progression, Aptitude, Potential, Nature and Star Soul.","pet",
        [
            Op("Set level","pet set {id} level {value}","Kibo levels follow account-level prerequisites and the official cap.",N("value","KIBO LEVEL · 1–100","100")),
            Op("Set Aptitude","pet set {id} grade {value}","Uses the species' official Aptitude tiers; species without Aptitude keep none.",C("value","APTITUDE","SSS","F","E","D","C","B","A","S","SS","SSS")),
            Op("Set bond","pet set {id} bond {value}","Sets the owned Kibo's bond level.",N("value","BOND LEVEL · 1–10","10")),
            Op("Set Potential","pet set {id} aptitude {stat} {value}","Official Potential levels only. IDs: 1 ATK, 3 DEF, 5 HP, 7 CRIT, 229 Mastery, 230 Break.",C("stat","POTENTIAL STAT","1","1","3","5","7","229","230"),N("value","POTENTIAL LEVEL · 1–9","9")),
            Op("Set Nature","pet set {id} gene {slot} {gene}","Choose a slot, a Nature and its rarity. A filled slot is replaced; an empty slot adds the Nature after the last one.",C("slot","NATURE SLOT","1","1","2","3","4","5","6","7"),N("gene","SELECT NATURE","0")),
            Op("Set Innate Nature","pet set {id} innate {innate}","Choose one of this species' Innate Natures or its default, then its rarity. It sits in front of the seven Nature slots.",N("innate","SELECT INNATE NATURE","default")),
            Op("Set Star Soul","pet set {id} starsoul {stage} {node}","Inspect lists this species' authored Star Soul stages and nodes. Skills follow the selected node.",N("stage","STAR SOUL STAGE","1"),N("node","NODE","1")),
            Op("Add missing Kibos","pet add-missing max","Adds one Level 100 Kibo per missing configuration, with SSS Aptitude where applicable. Already owned Kibos keep their progression.") with {NeedsSelection=false},
            Op("Add missing · full max","pet add-missing --max","Adds all missing supported species with maximum level, Aptitude, Potential, bond and supported Star Soul. Existing Kibos are kept.") with {NeedsSelection=false},
            Op("Max all Kibos","pet max-all","Maxes supported progression for all owned Kibos within official limits. Natures, Innates and assignments are preserved.") with {NeedsSelection=false},
            Op("Add Kibo copy","pet add {id} --max","Adds a fully maxed copy of the selected Kibo's species with its own inventory ID. The original is kept."),
            Op("Remove Kibo","pet remove {id} {heir}","Removes this Kibo and its progression. An optional free heir takes its character and roulette assignments. Duel slots clear; removing the active mount dismounts.",N("heir","HEIR KIBO ID · OR none","none")),
        ]),
        new("World","Official World Difficulty settings.","world",
        [Op("Set World Difficulty","world difficulty set {map} {value}","Changing the current map's World Difficulty reloads that scene. Leave combat and campaigns first.",C("map","MAP","100","100","101"),C("value","WORLD DIFFICULTY","1","1","2","3","4","5","6","7")) with {NeedsSelection=false}]),
    ];
}
