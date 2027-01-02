"""Is the model's gain believable? Tiny versions of it, and one trained on shuffled answers, which must gain nothing."""
import numpy as np, train as T, scoring as S, pandas as pd
early,late=T.split(T.load())
stops=sorted(early.stop_id.unique()); base=S.usual_table(early)
print("rule of thumb: median miss by stop, range, stops away (no machine learning)")
k=["stop_id","minutes_away","stops_away"]; g=early.groupby(k).miss_s.agg(["median","size"]); g=g[g["size"]>=30]["median"]
q=g.reindex(pd.MultiIndex.from_frame(late[k])).to_numpy(); q=np.where(np.isnan(q),S.simple_fix(base,late),q)
print("  average miss",round(np.abs(late.miss_s-q).mean(),1))
def go(cols,y=None,n=150):
    c=list(dict.fromkeys(["stop_id","direction"]+cols)); m=T.fit(T.prepare(early,c,stops),early.miss_s if y is None else y,dict(leaves=63,min_rows=500,rate=.1),n)
    return round(np.abs(late.miss_s-m.predict(T.prepare(late,c,stops),num_threads=3)).mean(),1)
print("stop+lead only",go(["lead_s"])); print("+stops_away",go(["lead_s","stops_away"]))
print("+position age, stopped",go(["lead_s","stops_away","since_position_s","stopped_now"]))
r=np.random.default_rng(1).permutation(early.miss_s.to_numpy()); print("answers shuffled (should be no better than simple fix)",go(T.LEAN,r))
print("0-2 min range, by stops away:"); z=early[early.minutes_away=="0-2"]; print(z.groupby(z.stops_away.clip(upper=4)).miss_s.agg(["size","median"]))
