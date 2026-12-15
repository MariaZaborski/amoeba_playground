-- | Fitting a shared preset link to the frames it is opened on. The link was
-- made on some other picture or clip, so parts of it may not fit: those are
-- dropped and reported, never an error.
module Amoeba.Link
  ( fitLink
  ) where

import Amoeba.Contract
import Data.List (find)

-- | Impacts after the last frame are dropped. Holds are dropped on loops; on
-- a clip each moves to the first frame time at or after its own, and is
-- dropped when there is none or when it lands where the hold before it is.
fitLink :: Timing -> Link -> LinkFit
fitLink timing link =
  LinkFit
    { fitIntense = linkIntense link
    , fitImpacts = map snd kept
    , fitKeptImpacts = map fst kept
    , fitHolds = holds
    , fitDroppedHolds = droppedHolds
    }
  where
    times = timingFrameTimes timing
    lastTime = foldl' (\_ t -> t) 0 times
    kept = filter ((<= lastTime) . impAt . snd) (zip [0 ..] (linkImpacts link))
    (holds, droppedHolds)
      | timingLoops timing = ([], map fst indexedHolds)
      | otherwise = snap Nothing indexedHolds
    indexedHolds = zip [0 ..] (linkHolds link)
    snap _ [] = ([], [])
    snap previous ((k, h) : rest) =
      case find (>= holdAt h) times of
        Just at | maybe True (< at) previous ->
          let (hs, ds) = snap (Just at) rest in (h {holdAt = at} : hs, ds)
        _ ->
          let (hs, ds) = snap previous rest in (hs, k : ds)
