-- Frontier Assault leaderboard: one best score per main account or arcade guest.
--
-- Frontier Assault is the arcade's rail shooter. Its scores are not comparable with the runner's
-- (arcade_scores), so it has its own table and its own two RPCs with the runner's rules:
--   * submit_assault_score keys the row on auth.uid() (alt profiles never get a row) and keeps the
--     higher score. best_sector, best_kills and best_ship are the values of the best-score run, not
--     independent maxima. best_ship is the flown fleet ship's template name, NULL without one.
--   * get_assault_leaderboard ranks everyone with a display name, coalesce(username, guest name);
--     ties share a rank. It returns the top p_limit ranks plus the caller's own row, and no ids.
--   * A guest's name lives in arcade_guest_names and is shared by both games: a name claimed in one
--     is the name shown in the other.
-- best_sector counts from 1. The bounds are a sanity check, not anti-cheat: a score is a client
-- claim.
--
-- Writes go through submit_assault_score only. Unlike arcade_scores, which has own-row INSERT,
-- UPDATE and DELETE policies, this table has no permissive write policy and client roles hold SELECT
-- alone. The RESTRICTIVE "No guest ..." policies are the ones every table a guest must not write
-- carries (20261019000002_arcade_guests.sql); they AND with any permissive policy added later.
--
-- cleanup_arcade_guests() needs no change (20261019000003_arcade_guest_cleanup_unnamed_only.sql). It
-- deletes anonymous users more than a day old with no arcade_guest_names row and reads no score
-- table. submit_assault_score refuses a guest without a name, so a guest who only played Assault has
-- that row and is kept, exactly like one who only ran.
--
-- ON DELETE CASCADE: handle_auth_user_delete (20260424000002_alt_accounts_triggers.sql) deletes the
-- public.users row of a deleted auth user, and the cascade removes the score with it.
--
-- Compatibility in both deploy orders: everything here is new, nothing existing changes.
--   * Client without the Assault board + migrated database: nothing calls the new functions.
--   * Client with the Assault board + unmigrated database: PostgREST answers PGRST202, which
--     arcadeService.ts turns into BoardUnavailableError, and the page shows no Assault board.
--
-- Read-only checks to run after applying are in
-- docs/superpowers/specs/2026-12-23-assault-scores-sql-checks.md (local, gitignored).
--
-- Tripwire: src/__tests__/supabase/assaultScores.test.ts.

BEGIN;

CREATE TABLE public.assault_scores (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  best_score integer NOT NULL CHECK (best_score BETWEEN 0 AND 1000000000),
  best_sector integer NOT NULL CHECK (best_sector BETWEEN 1 AND 10000),
  best_kills integer NOT NULL CHECK (best_kills BETWEEN 0 AND 10000000),
  best_ship text NULL
    CONSTRAINT assault_scores_best_ship_length
      CHECK (best_ship IS NULL OR char_length(best_ship) BETWEEN 1 AND 64),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX assault_scores_best_score_idx ON public.assault_scores (best_score DESC);

-- ---------------------------------------------------------------------------------------------
-- RLS and table grants
-- ---------------------------------------------------------------------------------------------

ALTER TABLE public.assault_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own assault score" ON public.assault_scores
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE POLICY "No guest inserts" ON public.assault_scores
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_anonymous_session());
CREATE POLICY "No guest updates" ON public.assault_scores
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.is_anonymous_session()) WITH CHECK (NOT public.is_anonymous_session());
CREATE POLICY "No guest deletes" ON public.assault_scores
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.is_anonymous_session());

-- Supabase grants every privilege on a new public table to authenticated by default.
REVOKE ALL ON TABLE public.assault_scores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.assault_scores TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------------------------

CREATE FUNCTION public.submit_assault_score(
  p_score integer,
  p_sector integer,
  p_kills integer,
  p_ship text DEFAULT NULL,
  p_guest_name text DEFAULT NULL
)
RETURNS TABLE (best integer, player_rank integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  guest boolean := public.is_anonymous_session();
  guest_name text := nullif(btrim(p_guest_name), '');
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF guest THEN
    -- A still-valid guest JWT outlives its auth user once cleanup deletes it; public.users has no
    -- FK to auth.users, so without this the insert below would recreate an orphan row.
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = uid) THEN
      RAISE EXCEPTION 'not authenticated';
    END IF;

    INSERT INTO public.users (id) VALUES (uid) ON CONFLICT (id) DO NOTHING;

    IF guest_name IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.arcade_guest_names
         WHERE lower(name) = lower(guest_name) AND user_id <> uid
      ) THEN
        RAISE EXCEPTION 'guest_name_taken' USING ERRCODE = '23505';
      END IF;
      -- A concurrent claim of the same name passes the check above and trips the lower(name)
      -- unique index here.
      BEGIN
        INSERT INTO public.arcade_guest_names (user_id, name)
        VALUES (uid, guest_name)
        ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name;
      EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'guest_name_taken' USING ERRCODE = '23505';
      END;
    ELSIF NOT EXISTS (SELECT 1 FROM public.arcade_guest_names WHERE user_id = uid) THEN
      RAISE EXCEPTION 'guest_name_required';
    END IF;
  ELSIF guest_name IS NOT NULL THEN
    RAISE EXCEPTION 'guest_name_for_account';
  END IF;

  INSERT INTO public.assault_scores AS a
    (user_id, best_score, best_sector, best_kills, best_ship, updated_at)
  VALUES (uid, p_score, p_sector, p_kills, NULLIF(p_ship, ''), now())
  ON CONFLICT (user_id) DO UPDATE
    SET best_score = EXCLUDED.best_score,
        best_sector = EXCLUDED.best_sector,
        best_kills = EXCLUDED.best_kills,
        best_ship = EXCLUDED.best_ship,
        updated_at = now()
    WHERE EXCLUDED.best_score > a.best_score;

  -- Rank uses the leaderboard's definition: players with a display name, ties share a rank.
  RETURN QUERY
  SELECT s.best_score,
         (SELECT count(*)::integer + 1
            FROM public.assault_scores o
            JOIN public.users u ON u.id = o.user_id
            LEFT JOIN public.arcade_guest_names g ON g.user_id = o.user_id
           WHERE coalesce(u.username, g.name) IS NOT NULL AND o.best_score > s.best_score)
    FROM public.assault_scores s
   WHERE s.user_id = uid;
END;
$$;

CREATE FUNCTION public.get_assault_leaderboard(p_limit integer DEFAULT 20)
RETURNS TABLE (
  player_rank integer,
  username text,
  best_score integer,
  is_me boolean,
  best_ship text,
  is_guest boolean,
  best_sector integer,
  best_kills integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ranked AS (
    SELECT coalesce(u.username, g.name) AS display_name,
           (u.username IS NULL AND g.user_id IS NOT NULL) AS guest,
           a.best_score,
           a.best_ship,
           a.best_sector,
           a.best_kills,
           a.user_id,
           rank() OVER (ORDER BY a.best_score DESC)::integer AS player_rank
      FROM public.assault_scores a
      JOIN public.users u ON u.id = a.user_id
      LEFT JOIN public.arcade_guest_names g ON g.user_id = a.user_id
     WHERE coalesce(u.username, g.name) IS NOT NULL
  )
  SELECT r.player_rank, r.display_name, r.best_score,
         coalesce(r.user_id = auth.uid(), false), r.best_ship, r.guest,
         r.best_sector, r.best_kills
    FROM ranked r
   WHERE r.player_rank <= LEAST(GREATEST(coalesce(p_limit, 20), 1), 100)
      OR r.user_id = auth.uid()
   ORDER BY r.player_rank, r.display_name;
$$;

-- Default privileges grant EXECUTE on a new public function to authenticated, so every client role
-- is revoked before the intended grants. Logged-out visitors read the board.
REVOKE ALL ON FUNCTION public.submit_assault_score(integer, integer, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_assault_score(integer, integer, integer, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_assault_leaderboard(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_assault_leaderboard(integer) TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
