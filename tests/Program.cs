using AzureCTL;
using System.Buffers.Binary;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

if(args.Length is <1 or >2)throw new ArgumentException("Pass a built Azurepro checkout and optional server executable. Tests copy its curated fixture and never edit its active save.");
var source=new CtlClient(args[0]).Root;
foreach(var category in new[]{"hero","soul"})
{
    var preset=Commands.Sections.Single(s=>s.Category==category).Operations.Single(o=>o.Template.SequenceEqual(new[]{category,"rarity-preset"}));
    Check(!preset.NeedsSelection&&preset.Fields.Length==0,"batch preset requires no individual selection");
    Check(!CtlReadTransport.IsReadOnly(preset.Expand("",new Dictionary<string,string>())),"batch preset uses mutation transport");
}
var kiboActions=Commands.Sections.Single(s=>s.Category=="pet").Operations;
var addKibos=kiboActions.Single(o=>o.Name=="Add missing Kibos");
var fullMissing=kiboActions.Single(o=>o.Name=="Add missing · full max");
var maxKibos=kiboActions.Single(o=>o.Name=="Max all Kibos");
var addCopy=kiboActions.Single(o=>o.Name=="Add Kibo copy");
var removeKibo=kiboActions.Single(o=>o.Name=="Remove Kibo");
Check(kiboActions.Single(o=>o.Name=="Set Nature").Fields.Single(f=>f.Key=="slot").Choices!.SequenceEqual(Enumerable.Range(1,7).Select(n=>n.ToString())),"exactly seven ordinary Nature slots");
Check(addCopy.Expand("4295467512",new Dictionary<string,string>()).SequenceEqual(new[]{"pet","add","500216","--max"}),"adding a copy strips the instance serial");
Check(removeKibo.Expand("4295467512",new Dictionary<string,string>{{"heir","none"}}).SequenceEqual(new[]{"pet","remove","4295467512"}),"removal preserves the full GUID and omits an absent heir");
Check(removeKibo.Expand("4295467512",new Dictionary<string,string>{{"heir","8590434808"}}).Last()=="8590434808","heir preserves full GUID");
Check(!fullMissing.NeedsSelection&&!maxKibos.NeedsSelection&&Commands.IsAddMissingKibos(fullMissing.Template),"collection actions require no Kibo selection");
var addKibosCommand=addKibos.Expand("",new Dictionary<string,string>());
var natureInspect="  innate 532057\n  gene slot 1: 533002\n  gene slot 2: 533005\n";
Check(Commands.IsSetNature(["pet","set","500057","gene","1","533003"])&&!Commands.IsSetNature(["pet","set","500057","genes","none"]),"Set Nature is recognised");
Check(string.Join(' ',Commands.NatureLoadout(["pet","set","500057","gene","1","533003"],natureInspect))=="pet set 500057 genes 533003,533005","Nature rarity replaces a filled slot");
Check(string.Join(' ',Commands.NatureLoadout(["pet","set","500057","gene","7","533010"],natureInspect))=="pet set 500057 genes 533002,533005,533010","Nature in an empty slot is added after the last");
Check(string.Join(' ',Commands.NatureLoadout(["pet","set","500057","gene","1","0"],natureInspect))=="pet set 500057 genes 533005","Clearing a slot moves later Natures up");
Check(string.Join(' ',Commands.NatureLoadout(["pet","set","500057","gene","1","0"],"  gene slot 1: 533002\n"))=="pet set 500057 genes none","Clearing the only Nature sends none");
Check(addKibos.Name=="Add missing Kibos"&&!addKibos.NeedsSelection&&addKibos.Fields.Length==0,"Kibo batch action needs only a player account");
Check(Commands.IsAddMissingKibos(addKibosCommand)&&!CtlReadTransport.IsReadOnly(addKibosCommand),"Kibo batch action uses mutation transport");
Check(addKibosCommand.SequenceEqual(new[]{"pet","add-missing","max"}),"Kibo batch explicitly requests the max grant");
Check(CtlClient.ActionError(addKibosCommand,new(false,"","Live CTL rejected the command: InvalidArguments")).Contains("run build.cmd"),"older Azurepro error explains how to update");
Check(CtlClient.ActionError(addKibosCommand,new(false,"","error: PetBoxFull"))=="error: PetBoxFull","capacity failure is kept");
Check(CtlReadTransport.IsReadOnly(["hero","list"])&&CtlReadTransport.IsReadOnly(["catalog","heroes"])&&CtlReadTransport.IsReadOnly(["world","difficulty","list"]),"direct reader accepts list queries");
Check(!CtlReadTransport.IsReadOnly(["hero","set","107002","level","60"])&&!CtlReadTransport.IsReadOnly(["gear","remove","1"])&&!CtlReadTransport.IsReadOnly(["world","difficulty","set","100","7"]),"mutations cannot enter direct reader");
var cache=new LibraryCache();var loads=0;
Task<List<LibraryItem>> CachedLoad(){loads++;return Task.FromResult(new List<LibraryItem>{new("1","Fixture","cached")});}
await cache.GetAsync(source,2,"hero",CachedLoad);await cache.GetAsync(source.ToUpperInvariant(),2,"hero",CachedLoad);
Check(loads==1,"repeat tab reads reuse loaded data");
await cache.GetAsync(source,3,"hero",CachedLoad);await cache.GetAsync(source,2,"gear",CachedLoad);await cache.GetAsync(source+"-other",2,"hero",CachedLoad);
Check(loads==4,"tab caches isolate players, categories and checkout folders");
cache.Invalidate(source,2);await cache.GetAsync(source,2,"hero",CachedLoad);await cache.GetAsync(source,3,"hero",CachedLoad);
Check(loads==5,"mutation invalidates current player without crossing accounts");
var previousHero=cache.GetAsync(source,2,"hero",CachedLoad);
var previousPet=cache.GetAsync(source,2,"pet",CachedLoad);
cache.Invalidate(source,2,"pet");
Check(ReferenceEquals(previousHero,cache.GetAsync(source,2,"hero",CachedLoad))&&!ReferenceEquals(previousPet,cache.GetAsync(source,2,"pet",CachedLoad)),"Kibo mutation refreshes only the owned Kibo list");
cache.Invalidate(source,2,"pet");
var pending=new TaskCompletionSource<List<LibraryItem>>();var first=cache.GetAsync(source,2,"pet",()=>pending.Task);
Check(ReferenceEquals(first,cache.GetAsync(source,2,"pet",CachedLoad)),"preload and tab click share one request");
cache.Clear();var fresh=cache.GetAsync(source,2,"pet",CachedLoad);pending.SetResult([]);await first;
Check(ReferenceEquals(fresh,cache.GetAsync(source,2,"pet",CachedLoad)),"old in-flight result cannot replace refreshed data");
try{await cache.GetAsync(source,2,"failure",()=>Task.FromException<List<LibraryItem>>(new IOException("fixture")));}catch(IOException){}
Check((await cache.GetAsync(source,2,"failure",CachedLoad)).Count==1,"failed preload is retried");
var migrationCase=Path.Combine(Path.GetTempPath(),"azurectl-layout-"+Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(Path.Combine(migrationCase,"server/scripts"));Directory.CreateDirectory(Path.Combine(migrationCase,"saves"));
File.WriteAllText(Path.Combine(migrationCase,"server/scripts/ctl.ps1"),"");
File.WriteAllText(Path.Combine(migrationCase,"saves/active.bin"),"existing save sentinel");
try{_ = new CtlClient(migrationCase);throw new Exception("Missing migration was accepted");}
catch(IOException e){Check(e.Message.Contains("one-time folder migration"),"actionable mixed-layout error");}
Check(File.ReadAllText(Path.Combine(migrationCase,"saves/active.bin"))=="existing save sentinel"&&!File.Exists(Path.Combine(migrationCase,"server/saves/active.bin")),"folder detection never moves or replaces saves");
var stage=Path.Combine(Path.GetTempPath(),"azurectl-qa-"+Guid.NewGuid().ToString("N"),"server");
Directory.CreateDirectory(Path.Combine(stage,"scripts"));Directory.CreateDirectory(Path.Combine(stage,"saves"));Directory.CreateDirectory(Path.Combine(stage,"zig-out/bin"));Directory.CreateDirectory(Path.Combine(stage,"assets/jp/maps"));
foreach(var name in new[]{"ctl.ps1","layout.ps1","diagnostics.ps1","project-paths.ps1","save-bin.ps1"})File.Copy(Path.Combine(source,"scripts",name),Path.Combine(stage,"scripts",name));
foreach(var id in new[]{100,101})File.Copy(Path.Combine(source,$"assets/jp/maps/worldmap_{id}.bin"),Path.Combine(stage,$"assets/jp/maps/worldmap_{id}.bin"));
var exe=Path.Combine(stage,"zig-out/bin/zetsa-gamesv-jp.exe");
File.Copy(args.Length==2?Path.GetFullPath(args[1]):Path.Combine(source,"zig-out/bin/zetsa-gamesv-jp.exe"),exe);
File.Copy(Path.Combine(source,"assets/saves/maxed.bin"),Path.Combine(stage,"saves/active.bin"));
var ctl=new CtlClient(stage);
var bytes=File.ReadAllBytes(ctl.SavePath);
Check(SaveAccounts.Decode(bytes).Any(x=>x.Id==2),"fixture account discovery");
var bad=(byte[])bytes.Clone();bad[^1]^=1;ExpectBadSave(bad);
ExpectBadSave(bytes[..63]);bad=(byte[])bytes.Clone();bad[8]=2;ExpectBadSave(bad);
foreach(var section in Commands.Sections)foreach(var op in section.Operations)
{
    var command=op.Expand("107002",op.Fields.ToDictionary(x=>x.Key,x=>x.Default));
    Check(command.Length>1&&!command.Any(x=>x.Contains('{')||x.Length==0),"complete command template: "+op.Name);
}
var list=await ctl.RunAsync(2,["hero","list"]);
Check(list.Success&&CtlClient.ParseList("hero",list.Output).Count>=23,"offline stderr output and owned library");
var wrapper=Path.Combine(stage,"scripts/ctl.ps1");var originalWrapper=File.ReadAllText(wrapper);
try
{
    File.WriteAllText(wrapper,"throw 'Read query unexpectedly started PowerShell'");
    var timer=Stopwatch.StartNew();var fast=await ctl.RunAsync(2,["hero","list"]);timer.Stop();
    Check(fast.Success&&CtlClient.ParseList("hero",fast.Output).Count>=23,"offline lists bypass PowerShell wrapper");
    Console.WriteLine($"Direct offline character list: {timer.ElapsedMilliseconds} ms");
}
finally{File.WriteAllText(wrapper,originalWrapper);}
Check(CtlClient.ParseList("pet","500057\tconfig 500057\tlevel 100\tgrade SSS\tbond 10")[0].Name=="Chonoko","official Kibo display names");
Check(CtlClient.ParseList("pet","918273\tconfig 500057\tlevel 100")[0].ImageKey=="pet/500057","Kibo image uses species, not owned GUID");
Check(CtlClient.ParseList("gear","918273\tconfig 1010211\tlevel 9")[0].ImageKey=="gear/1010211","equipment image uses config, not owned GUID");
Check(CtlClient.ParseList("gear","1010211\tslot 1\trarity 0")[0].ImageKey=="gear/1010211","equipment catalog image uses config");
Check(CtlClient.ParseList("hero","104001\tCHIYO\tlevel 100")[0].ImageKey=="hero/104001","Chiyo portrait mapping");
Check(CtlClient.ParseList("soul","10164\tlevel 100")[0].ImageKey=="soul/10164","Chiyo Anima image mapping");
Check(!Directory.Exists(Path.Combine(stage,"saves/backups")),"read did not create backups");
var petsCatalogResult=await ctl.RunAsync(2,["catalog","pets"]);
Check(petsCatalogResult.Success,"official Kibo catalog available");
var petsCatalog=CtlClient.ParseList("pets",petsCatalogResult.Output);
Check(petsCatalog.Count>0&&petsCatalog.All(p=>p.Name!="Kibo "+p.Id),"names cover all supported Kibo configurations");
var ownedResult=await ctl.RunAsync(2,["pet","list"]);
Check(ownedResult.Success,"owned Kibo list available");
var originalPets=CtlClient.ParseList("pet",ownedResult.Output);
var missingCount=petsCatalog.Select(p=>p.ImageKey).Except(originalPets.Select(p=>p.ImageKey)).Count();
var natureKibo=originalPets.First(p=>p.ImageKey=="pet/500057").Id;
async Task<string> Natures()
{
    var shown=await ctl.RunAsync(2,["pet","inspect",natureKibo]);Check(shown.Success,"Kibo inspect for Natures");
    return string.Join(',',System.Text.RegularExpressions.Regex.Matches(shown.Output,@"gene slot \d+: (\d+)").Select(m=>m.Groups[1].Value).Where(v=>v!="0"));
}
async Task<string> SetNature(string slot,string nature)
{
    var sent=await Commands.ResolveAsync(ctl,2,Commands.Sections.Single(s=>s.Category=="pet").Operations.Single(o=>o.Name=="Set Nature").Expand(natureKibo,new Dictionary<string,string>{["slot"]=slot,["gene"]=nature}));
    var answer=await ctl.RunAsync(2,sent);Check(answer.Success,"Set Nature applies: "+string.Join(' ',sent)+" "+answer.Error+answer.Output);
    return await Natures();
}
Check((await ctl.RunAsync(2,["pet","set",natureKibo,"genes","533006,533002,533035"])).Success&&await Natures()=="533006,533002,533035","Nature fixture loadout");
Check(await SetNature("2","533072")=="533006,533072,533035","Set Nature replaces a filled middle slot on the server");
Check(await SetNature("1","0")=="533072,533035","Clear Nature slot moves later Natures up on the server");
Check(await SetNature("7","533002")=="533072,533035,533002","Set Nature in an empty slot appends on the server");
Check(await SetNature("3","533003")=="533072,533035,533003","Set Nature changes the last slot's rarity on the server");
async Task<bool> SetInnate(string innate,string shown)
{
    var answer=await ctl.RunAsync(2,Commands.Sections.Single(s=>s.Category=="pet").Operations.Single(o=>o.Name=="Set Innate Nature").Expand(natureKibo,new Dictionary<string,string>{["innate"]=innate}));
    var after=await ctl.RunAsync(2,["pet","inspect",natureKibo]);
    return answer.Success&&after.Output.Contains("innate "+shown);
}
Check(await SetInnate("532056","532056")&&await SetInnate("532058","532058"),"Innate Nature rarity switches on the server");
Check(await SetInnate("default","532067")&&await Natures()=="533072,533035,533003","Innate default restores the species Innate and keeps Natures");
Check(!(await ctl.RunAsync(2,["pet","set",natureKibo,"innate","999999"])).Success,"Innate from another species is rejected");

var probe=new TcpListener(IPAddress.Loopback,0);probe.Start();var port=((IPEndPoint)probe.LocalEndpoint).Port;probe.Stop();
var info=new ProcessStartInfo(exe){WorkingDirectory=stage,UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,RedirectStandardOutput=true};
info.ArgumentList.Add("-a");info.ArgumentList.Add($"127.0.0.1:{port}");info.Environment["AZUREPRO_SAVE_FILE"]=ctl.SavePath;
using var server=Process.Start(info)!;var listening=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
server.ErrorDataReceived+=(_,e)=>{if(e.Data?.Contains($"listening at 127.0.0.1:{port}")==true)listening.TrySetResult();};server.BeginErrorReadLine();server.BeginOutputReadLine();
try
{
    await listening.Task.WaitAsync(TimeSpan.FromSeconds(10));
    using var tcp=new TcpClient{ReceiveBufferSize=4*1024*1024};await tcp.ConnectAsync(IPAddress.Loopback,port);using var stream=tcp.GetStream();stream.ReadTimeout=8000;
    Wire.Send(stream,5001,1,[10,5,..Encoding.UTF8.GetBytes("maxed")]);Wire.Until(stream,5001,1);
    Wire.Send(stream,9100,2,[]);Wire.Until(stream,9100,2);
    var deadline=DateTime.UtcNow.AddSeconds(5);while(!ctl.IsLive){Check(DateTime.UtcNow<deadline,"live endpoint ready");await Task.Delay(50);}
    uint sequence=100;
    async Task<(CommandResult Result,List<int> Pushes)> Run(string[] command)
    {
        var answer=await ctl.RunAsync(2,command);Wire.Send(stream,503,++sequence,[]);return(answer,Wire.Until(stream,503,sequence));
    }
    var addedKibos=await Run(addKibosCommand);
    Check(addedKibos.Result.Success&&addedKibos.Result.Output==$"Added {missingCount} Kibo.","live Kibo batch reports newly granted configurations");
    if(missingCount>0)Check(addedKibos.Pushes.Contains(6517),"Kibo batch refreshes the native pet inventory");
    var ownedAfter=await ctl.RunAsync(2,["pet","list"]);
    var petsAfter=CtlClient.ParseList("pet",ownedAfter.Output);
    Check(ownedAfter.Success&&petsAfter.Count==originalPets.Count+missingCount&&petsCatalog.All(p=>petsAfter.Any(o=>o.ImageKey==p.ImageKey))&&originalPets.All(petsAfter.Contains),"Kibo library includes every supported configuration and preserves owned rows");
    var addedAgain=await Run(addKibosCommand);
    Check(addedAgain.Result.Success&&addedAgain.Result.Output=="Added 0 Kibo.","repeating the Kibo batch is a no-op");
    Check(ctl.IsLive&&await SetNature("2","533006")=="533072,533006,533003","live Set Nature replaces a filled slot");
    Check(await SetInnate("532057","532057"),"live Innate Nature rarity switch");
    var copyResult=await Run(addCopy.Expand("4295467353",new Dictionary<string,string>())); // species 500057
    Check(copyResult.Result.Success,"add a maxed Kibo copy live");
    var copyId=System.Text.RegularExpressions.Regex.Match(copyResult.Result.Output,@"Added Kibo (\d+)").Groups[1].Value;
    Check(ulong.Parse(copyId)>uint.MaxValue,"new copy has an owned instance GUID");
    var copied=await ctl.RunAsync(2,["pet","inspect",copyId]);
    Check(copied.Success&&copied.Output.Contains("level 100"),"copy is max level");
    Check((await Run(removeKibo.Expand(copyId,new Dictionary<string,string>{{"heir","none"}}))).Result.Success,"remove copy live");
    Check(!(await ctl.RunAsync(2,["pet","list"])).Output.Split('\n').Any(line=>line.StartsWith(copyId+"\t")),"removed copy leaves the live library");
    Check((await Run(fullMissing.Expand("",new Dictionary<string,string>()))).Result.Success,"full-progression missing grant is supported");
    Check((await Run(maxKibos.Expand("",new Dictionary<string,string>()))).Result.Success,"max all owned Kibos is supported");
    Check((await Run(["hero","set","107002","talent","1"])).Result.Success,"live talent edit");
    var level=await Run(["hero","set","107002","level","60"]);Check(level.Result.Success,"live level edit");
    Check(level.Pushes.Contains(10006)&&level.Pushes.LastIndexOf(5008)>level.Pushes.LastIndexOf(10006),"same-command menu repaint order");
    var before=SHA256.HashData(File.ReadAllBytes(ctl.SavePath));
    Check(!(await Run(["hero","set","107002","level","101"])).Result.Success,"official limit rejection");
    Check(before.SequenceEqual(SHA256.HashData(File.ReadAllBytes(ctl.SavePath))),"rejected edit leaves save unchanged");
    File.WriteAllText(wrapper,"throw 'Live read unexpectedly started PowerShell'");
    try
    {
        var inspect=await Run(["hero","inspect","107002"]);Check(inspect.Result.Success&&inspect.Result.Output.Contains("level 60"),"live read bypasses wrapper and sees in-memory state");
        Check((await ctl.RunAsync(2,["catalog","heroes"])).Success,"live catalog uses compiled tables without opening locked save");
    }
    finally{File.WriteAllText(wrapper,originalWrapper);}
    Check(!Directory.Exists(Path.Combine(stage,"saves/backups")),"live commands do not create backups");
}
finally{if(!server.HasExited)server.Kill();await server.WaitForExitAsync();}
var offline=await ctl.RunAsync(2,["hero","inspect","107002"]);Check(offline.Success&&offline.Output.Contains("level 60"),"persistence after server exit");
Check(!Directory.Exists(Path.Combine(stage,"saves/backups")),"no backup saves");
Console.WriteLine("PASS: account/checksum validation, all command templates, offline catalogs, live mutation, Kibo completion and idempotence, official limits, repaint order, persistence and no backups.");
Console.WriteLine("Isolated evidence: "+stage);

static void Check(bool condition,string message){if(!condition)throw new Exception("FAIL: "+message);}
static void ExpectBadSave(byte[] bytes){try{SaveAccounts.Decode(bytes);}catch(IOException){return;}throw new Exception("Invalid save was accepted");}

static class Wire
{
    static readonly byte[] Key=Convert.FromHexString("5254455767647374255e263233666238372a235733726466643637572423265e2a262a4023212444466564667479245e25545723234523402524647354485e2a262a266661736466613c3e3c3f3e3e4c666466646646245424676761647366345e266b254023242a2923214647464447732423252526254447466561776566");
    static void Crypt(Span<byte> bytes,int size){for(var i=0;i<bytes.Length;i++)bytes[i]^=Key[(size/3+i)%Key.Length];}
    public static void Send(NetworkStream stream,ushort id,uint sequence,byte[] body)
    {
        var frame=new byte[25+body.Length];BinaryPrimitives.WriteUInt32BigEndian(frame,(uint)frame.Length);BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(5),id);BinaryPrimitives.WriteUInt32BigEndian(frame.AsSpan(9),sequence);body.CopyTo(frame,25);Crypt(frame.AsSpan(7),frame.Length);stream.Write(frame);
    }
    public static List<int> Until(NetworkStream stream,int expected,uint sequence)
    {
        var ids=new List<int>();var header=new byte[7];
        while(true)
        {
            stream.ReadExactly(header);var size=checked((int)BinaryPrimitives.ReadUInt32BigEndian(header));if(size<25||size>16*1024*1024)throw new IOException("Invalid frame size");
            var id=BinaryPrimitives.ReadUInt16BigEndian(header.AsSpan(5));var payload=new byte[size-7];stream.ReadExactly(payload);Crypt(payload,size);
            if(id==5003)throw new IOException("Server forced a relog");
            if(id==expected&&BinaryPrimitives.ReadUInt32BigEndian(payload.AsSpan(2))==sequence){if(BinaryPrimitives.ReadUInt16BigEndian(payload)!=0)throw new IOException("Protocol rejected request");return ids;}
            ids.Add(id);
        }
    }
}
