"""Plain facts about the training table, for CHECK-IN 1."""
import pandas as pd

import build_table as B
from common import A
from features import FEATURES

TRAIN = ["service_day", "trip_id", "same_id_number"]


def clock(column, form="%m-%d %H:%M:%S"):
    return pd.to_datetime(column, unit="s", utc=True).dt.tz_convert(A.NY).dt.strftime(form)


def main():
    pd.set_option("display.width", 220, "display.max_columns", 40, "display.max_rows", 100)
    t = pd.read_parquet(B.TABLE)
    ok = t[t.arrival_status == B.OK]
    print(f"\n{len(t):,} rows, {t[TRAIN].drop_duplicates().shape[0]:,} trips listed, {ok[TRAIN].drop_duplicates().shape[0]:,} with a trusted arrival, "
          f"{t.service_day.nunique()} service days, {t.stop_id.nunique()} stops counting each direction")
    print("\nArrivals:\n", pd.crosstab([t.outcome, t.detail.str.replace(r"(next seen).*", r"\1 beyond it", regex=True)], t.arrival_status).to_string())
    print("\nShare without a trusted arrival, %:\n", (100 * t.arrival_status.ne(B.OK).groupby([t.minutes_away, t.assigned]).agg(["mean"])).unstack().round(1).to_string())
    print("\nWorst stops for that, %:\n", (100 * t.arrival_status.ne(B.OK).groupby(t.stop_id).mean()).nlargest(6).round(1).to_string())
    print("\nBlank columns, %:\n", (100 * ok[FEATURES].isna().mean()).loc[lambda x: x > 0].round(2).to_string())
    print("\nRows and misses by day:\n", t.groupby("service_day").agg(rows=("made", "size"), no_arrival=("miss_s", lambda x: int(x.isna().sum())),
          average_miss=("miss_s", lambda x: x.abs().mean()), middle_miss=("miss_s", "median")).round(0).to_string())
    print("\nMiss by minutes away (minus means the train came early):\n", ok.groupby("minutes_away").miss_s.describe(percentiles=[.05, .5, .95]).round(0).to_string())
    gap = ok.drop_duplicates([*TRAIN, "stop_id"]).mta_minus_stop_s.dropna()
    print(f"\nMTA's own arrival time minus the first 'stopped' time: {100 * gap.between(29, 31).mean():.1f}% are 30 s, {100 * (gap == 0).mean():.1f}% are 0 s")
    for add in (0, 30):
        m = ok.miss_s + add
        print(f"  arrivals {add} s later: average miss {m.abs().mean():.1f} s; after subtracting one fixed number, {min((m - c).abs().mean() for c in range(-90, 91, 5)):.1f} s")
    print("\nOdd:", f"{(ok.miss_s.abs() > 1200).sum()} misses over 20 minutes,", f"{(t.same_id_number > 1).sum()} rows from a second train with the same ID,",
          f"{(t.gap_ahead_s <= 0).sum()} gaps of zero or less, {(t.late_s.abs() > 3600).sum()} more than an hour off the first listing")
    s = ok.sample(10, random_state=7).sort_values("made")
    print("\n10 sample rows:\n", s.assign(made=clock(s.made), predicted=clock(s.predicted, "%H:%M:%S"), actual=clock(s.actual, "%H:%M:%S"))[
        ["trip_id", "stop_id", "direction", "made", "predicted", "actual", "miss_s", "lead_s", "late_s", "gap_ahead_s", "change_120s", "last_train_miss_s", "usual_miss_s"]].round(0).to_string(index=False))


if __name__ == "__main__":
    main()
