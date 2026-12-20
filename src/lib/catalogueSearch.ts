export const aliases: Record<string, string> = {
  cbc: "Complete blood count", "thyroid-profile": "TFT", tsh: "Thyroid stimulating hormone",
  hba1c: "Glycated haemoglobin", "fasting-blood-sugar": "FBS",
  "post-prandial-blood-sugar": "PPBS", "liver-function-test": "LFT", "kidney-function-test": "KFT",
};

export function matchesCatalogue(query: string, slug: string, ...terms: string[]) {
  const normalize = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const text = normalize([slug, aliases[slug], ...terms].join(" "));
  return normalize(query).split(/ +/).every(word => text.includes(word));
}

// Suggestions only. Never infer a billable item from an approximate match.
export function suggestsTest(query:string,...terms:string[]){
 const word=query.trim().toLowerCase();
 if(!/^[a-z0-9]{3,32}$/.test(word))return false;
 return terms.join(" ").toLowerCase().split(/[^a-z0-9]+/).some(candidate=>{
  if(candidate.length<3||Math.abs(candidate.length-word.length)>1)return false;
  let i=0;
  while(i<word.length&&word[i]===candidate[i])i++;
  const suffix=word.slice(i+1);
  return candidate===word
    ||(word.length>candidate.length&&suffix===candidate.slice(i))
    ||(word.length<candidate.length&&word.slice(i)===candidate.slice(i+1))
    ||(word.length===candidate.length&&(suffix===candidate.slice(i+1)
      ||(word[i]===candidate[i+1]&&word[i+1]===candidate[i]&&word.slice(i+2)===candidate.slice(i+2))));
 });
}
