using System.Text.Json;

namespace AzureCTL;

sealed record GeneOption(uint Id,string Name,string Effect,uint FruitId,int Rarity)
{
    public override string ToString()=>Id==0?Name:$"{Name} · {Id}";
}

/// Innates (pet_dna talentDnaType 1) each Kibo species can have, as Azurepro accepts them.
static class InnateCatalog
{
    public const string DefaultPrefix="Species default · ";
    sealed record Species(uint Default,uint[] Listed);
    sealed record Innate(string Name,string Effect,int Rarity);
    sealed record Data(Dictionary<string,Species> Species,Dictionary<string,Innate> Innates);
    static readonly Data Catalog=Load();
    static Data Load()
    {
        using var stream=typeof(InnateCatalog).Assembly.GetManifestResourceStream("AzureCTL.Innates.json")??throw new InvalidDataException("The official Innate catalog is missing.");
        var data=JsonSerializer.Deserialize<Data>(stream,new JsonSerializerOptions{PropertyNameCaseInsensitive=true});
        if(data?.Species is not{Count:>0}||data.Innates is not{Count:>0}||data.Species.Values.Any(s=>s.Listed.Length==0||!s.Listed.Contains(s.Default)||s.Listed.Any(i=>!data.Innates.ContainsKey(i.ToString()))))
            throw new InvalidDataException("The official Innate catalog is invalid.");
        return data;
    }
    static GeneOption Option(uint id){var innate=Catalog.Innates[id.ToString()];return new(id,innate.Name,innate.Effect,0,innate.Rarity);}
    /// Kibo GUIDs keep the species configuration in their low 32 bits.
    public static uint? SpeciesOf(string guid)=>ulong.TryParse(guid,out var value)&&value!=0?(uint)(value&0xffffffff):null;
    /// "Species default" first, then the species' own Innates by tier; empty when it has none.
    public static List<GeneOption> Options(uint? species)
    {
        if(species is not{} id||!Catalog.Species.TryGetValue(id.ToString(),out var row))return [];
        var fallback=Option(row.Default);
        return [new(0,DefaultPrefix+fallback.Name,fallback.Effect,0,fallback.Rarity),..row.Listed.Select(Option).OrderByDescending(x=>x.Rarity).ThenBy(x=>x.Name,StringComparer.CurrentCultureIgnoreCase)];
    }
}

static class GeneCatalog
{
    public static readonly GeneOption Clear=new(0,"Clear Nature slot","Removes this slot's Nature. Later Natures move up one slot.",0,0);
    public static readonly IReadOnlyList<GeneOption> Entries=Load();
    static IReadOnlyList<GeneOption> Load()
    {
        using var stream=typeof(GeneCatalog).Assembly.GetManifestResourceStream("AzureCTL.Genes.json")??throw new InvalidDataException("The official gene catalog is missing.");
        using var doc=JsonDocument.Parse(stream);
        var entries=doc.RootElement.GetProperty("genes").Deserialize<GeneOption[]>(new JsonSerializerOptions{PropertyNameCaseInsensitive=true})??[];
        if(entries.Length==0||entries.Any(x=>x.Id==0||string.IsNullOrWhiteSpace(x.Name)||string.IsNullOrWhiteSpace(x.Effect))||entries.Select(x=>x.Id).Distinct().Count()!=entries.Length)
            throw new InvalidDataException("The official gene catalog is invalid.");
        return [Clear,..entries.OrderBy(x=>x.Name,StringComparer.CurrentCultureIgnoreCase).ThenBy(x=>x.Id)];
    }
    public static List<GeneOption> Search(string query)=>Entries.Where(g=>$"{g.Name} {g.Id} {g.Effect} {g.FruitId}".Contains(query,StringComparison.CurrentCultureIgnoreCase)).ToList();
}

sealed class GenePicker : Panel
{
    readonly Pill button=new("Choose a Nature");
    readonly Func<List<GeneOption>>? innates;
    readonly string noun;
    GeneOption selected=GeneCatalog.Clear;
    bool syncingRarity;
    /// Normal/Superior/Outstanding of the chosen Nature; switching it picks the same Nature at that rarity.
    public Choice Rarity { get; }=new(){Enabled=false};
    static int Split(string name)=>name.LastIndexOf(" - ",StringComparison.Ordinal);
    static string Family(string name)=>Split(name) is var i&&i>=0?name[..i]:name;
    static string Tier(string name)=>Split(name) is var i&&i>=0?name[(i+3)..]:"";
    /// The real Nature behind the selection; the species default stands for its own Innate.
    string BaseName=>innates!=null&&selected.Id==0&&selected.Name.StartsWith(InnateCatalog.DefaultPrefix,StringComparison.Ordinal)?selected.Name[InnateCatalog.DefaultPrefix.Length..]:selected.Name;
    List<GeneOption> Siblings()
    {
        var name=BaseName;if(Tier(name).Length==0)return [];
        IEnumerable<GeneOption> pool=innates!=null?innates():GeneCatalog.Entries;
        return pool.Where(g=>g.Id!=0&&Tier(g.Name).Length>0&&Family(g.Name)==Family(name)).OrderBy(g=>g.Rarity).ToList();
    }
    void SyncRarity()
    {
        var tiers=Siblings().Select(g=>Tier(g.Name)).ToList();var current=Tier(BaseName);
        syncingRarity=true;Rarity.Items.Clear();
        if(tiers.Count==0)Rarity.Items.Add(selected.Id==0&&innates==null?"—":current.Length>0?current:"Fixed");else Rarity.Items.AddRange(tiers);
        Rarity.SelectedIndex=-1;Rarity.SelectedIndex=Math.Max(0,Rarity.Items.IndexOf(current));syncingRarity=false;
        Rarity.Enabled=tiers.Count>1;Rarity.AccessibleDescription=Rarity.Enabled?"Switches to the same "+noun+" at another rarity.":"";Rarity.Invalidate();
    }
    void ChangeRarity()
    {
        if(syncingRarity||Rarity.SelectedItem is not string tier)return;
        if(Siblings().FirstOrDefault(g=>Tier(g.Name)==tier) is not{} next||next.Id==selected.Id)return;
        selected=next;UpdateText();SelectedIndexChanged?.Invoke(this,EventArgs.Empty);
    }
    /// The CTL value: a gene or Innate ID, or "default" for the species' default Innate.
    public string SelectedId=>innates!=null&&selected.Id==0?"default":selected.Id.ToString(System.Globalization.CultureInfo.InvariantCulture);
    public event EventHandler? SelectedIndexChanged;
    public GenePicker():this(null){}
    /// An Innate picker offering only the current Kibo species' Innates.
    public static GenePicker ForInnates(Func<List<GeneOption>> options)=>new(options);
    GenePicker(Func<List<GeneOption>>? innateOptions)
    {
        innates=innateOptions;noun=innates==null?"Nature":"Innate Nature";
        DoubleBuffered=true;SetStyle(ControlStyles.ResizeRedraw,true);
        BackColor=Ui.Surface;Controls.Add(button);button.Dock=DockStyle.Fill;
        button.Click+=(_,_)=>Choose();Rarity.SelectedIndexChanged+=(_,_)=>ChangeRarity();Reset();
    }
    /// Starts over from the species default when the selected Kibo changes.
    public void Reset(){if(innates!=null)selected=innates().FirstOrDefault()??new(0,"No Innate Nature for this Kibo","",0,0);UpdateText();}
    void UpdateText(){button.Text=selected.ToString();button.AccessibleName=(innates==null?"Nature: ":"Innate Nature: ")+selected.Name;button.AccessibleDescription=selected.Effect;SyncRarity();}
    List<GeneOption> Search(string query)=>innates==null?GeneCatalog.Search(query):innates().Where(g=>$"{g.Name} {g.Id} {g.Effect}".Contains(query,StringComparison.CurrentCultureIgnoreCase)).ToList();
    void Choose()
    {
        if(innates!=null&&innates().Count==0){Reset();return;}
        var scale=Ui.Scale(this);int Px(float x)=>(int)Math.Round(x*scale);
        using var dialog=new Form{Text=innates==null?"Select Nature":"Select Innate Nature",BackColor=Ui.Bg,ForeColor=Ui.Text,StartPosition=FormStartPosition.CenterParent,ClientSize=new(Px(820),Px(600)),MinimumSize=new(Px(620),Px(440)),AutoScaleMode=AutoScaleMode.None};
        var search=new Input(innates==null?"Search Natures by name, ID or effect":"Search this Kibo's Innate Natures by name, ID or effect");
        var list=new ListBox{BackColor=Ui.Surface,ForeColor=Ui.Text,BorderStyle=BorderStyle.None,DrawMode=DrawMode.OwnerDrawFixed,ItemHeight=Px(62),IntegralHeight=false};
        var detail=new TextBox{Multiline=true,ReadOnly=true,BorderStyle=BorderStyle.None,BackColor=Ui.Field,ForeColor=Ui.Text,ScrollBars=ScrollBars.Vertical};
        var choose=new Pill("Select "+noun,true);var count=Ui.Label("",12);var cancel=new Pill("Cancel");
        dialog.Controls.AddRange([search,list,detail,count,choose,cancel]);
        var fonts=new Dictionary<(int Size,bool Bold),Font>();
        Font ScaledFont(float size,bool bold=false)
        {
            var key=((int)Math.Round(size*scale*64),bold);
            if(!fonts.TryGetValue(key,out var font))fonts[key]=font=Ui.Font(key.Item1/64f,bold);
            return font;
        }
        void Layout()
        {
            var w=dialog.ClientSize.Width;var h=dialog.ClientSize.Height;var pad=Px(20);
            scale=Math.Max(.5f,MathF.Round(Math.Min(w/820f,h/600f)*64)/64);
            pad=Px(20);
            dialog.SuspendLayout();
            dialog.Font=search.Box.Font=detail.Font=ScaledFont(14);list.Font=ScaledFont(16);
            count.Font=ScaledFont(12);choose.Font=cancel.Font=ScaledFont(14,true);list.ItemHeight=Px(62);
            search.SetBounds(pad,pad,w-2*pad,Px(42));count.SetBounds(pad,Px(70),w-2*pad,Px(22));
            list.SetBounds(pad,Px(100),w-2*pad,Math.Max(Px(100),h-Px(264)));
            detail.SetBounds(pad,h-Px(150),w-2*pad,Px(78));
            choose.SetBounds(w-Px(300),h-Px(56),Px(170),Px(36));cancel.SetBounds(w-Px(118),h-Px(56),Px(98),Px(36));
            dialog.ResumeLayout(false);dialog.Invalidate(true);
        }
        void Filter()
        {
            list.BeginUpdate();list.Items.Clear();list.Items.AddRange(Search(search.Box.Text.Trim()).Cast<object>().ToArray());
            list.SelectedItem=list.Items.Cast<GeneOption>().FirstOrDefault(x=>x.Id==selected.Id);
            if(list.SelectedIndex<0&&list.Items.Count>0)list.SelectedIndex=0;
            list.EndUpdate();count.Text=$"{list.Items.Count} entries · "+(innates==null?"official Nature catalog":"Innate Natures this species can have");choose.Enabled=list.SelectedItem!=null;
        }
        list.DrawItem+=(_,e)=>
        {
            if(e.Index<0)return;var gene=(GeneOption)list.Items[e.Index];var active=(e.State&DrawItemState.Selected)!=0;
            using var brush=new SolidBrush(active?Ui.Selected:Ui.Surface);e.Graphics.FillRectangle(brush,e.Bounds);
            Ui.TextIn(e.Graphics,gene.ToString(),list.Font,active?Ui.Accent:Ui.Text,new(e.Bounds.X+Px(12),e.Bounds.Y+Px(3),e.Bounds.Width-Px(24),Px(27)));
            Ui.TextIn(e.Graphics,gene.Effect,detail.Font,Ui.Dim,new(e.Bounds.X+Px(12),e.Bounds.Y+Px(30),e.Bounds.Width-Px(24),Px(26)));
        };
        list.SelectedIndexChanged+=(_,_)=>{choose.Enabled=list.SelectedItem!=null;detail.Text=list.SelectedItem is GeneOption g?(g.Id==0?g.Name:$"{g.Name} · ID {g.Id}")+$"\r\n{g.Effect}"+(g.FruitId!=0?$"\r\nFruit {g.FruitId} · Rarity {g.Rarity}":g.Rarity!=0?$"\r\nRarity {g.Rarity}":""):"";};
        void Pick(){if(list.SelectedItem is not GeneOption gene)return;selected=gene;UpdateText();SelectedIndexChanged?.Invoke(this,EventArgs.Empty);dialog.DialogResult=DialogResult.OK;dialog.Close();}
        choose.Click+=(_,_)=>Pick();list.DoubleClick+=(_,_)=>Pick();cancel.Click+=(_,_)=>dialog.Close();
        list.KeyDown+=(_,e)=>{if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;Pick();}};
        search.Box.TextChanged+=(_,_)=>Filter();dialog.Resize+=(_,_)=>Layout();
        Layout();Filter();dialog.Shown+=(_,_)=>search.Box.Focus();
        try{dialog.ShowDialog(FindForm());}finally{dialog.Dispose();foreach(var font in fonts.Values)font.Dispose();}
    }
}
