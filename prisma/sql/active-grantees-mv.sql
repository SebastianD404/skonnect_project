CREATE MATERIALIZED VIEW IF NOT EXISTS active_grantees_mv AS
WITH base AS (
  SELECT
    g."id" AS grantee_id,
    g."userId" AS user_id,
    CASE
      WHEN NULLIF(BTRIM(kp."firstName"), '') IS NOT NULL
        AND NULLIF(BTRIM(kp."lastName"), '') IS NOT NULL
      THEN UPPER(CONCAT_WS(
        ', ',
        BTRIM(kp."lastName"),
        BTRIM(kp."firstName"),
        NULLIF(BTRIM(kp."middleName"), '')
      ))
      ELSE UPPER(REGEXP_REPLACE(BTRIM(u."fullName"), '\s+', ' ', 'g'))
    END AS full_name,
    u."fullName" AS user_full_name,
    u."email" AS email,
    u."phoneNumber" AS phone_number,
    kp."firstName" AS profile_first_name,
    kp."middleName" AS profile_middle_name,
    kp."lastName" AS profile_last_name,
    kp."fullName" AS profile_full_name,
    g."school" AS school,
    g."yearLevel" AS year_level,
    g."status"::text AS status,
    g."dateEnrolled" AS enrolled_at,
    g."graduatedAt" AS graduated_at,
    g."graduationReadyAt" AS graduation_ready_at,
    g."exitClearanceStatus"::text AS exit_clearance_status,
    g."exitClearanceStatus" = 'SUBMITTED' AS has_clearance_submitted,
    g."exitClearanceUrl" AS exit_clearance_url,
    g."exitClearanceFileName" AS exit_clearance_file_name,
    g."exitClearanceSubmittedAt" AS exit_clearance_submitted_at,
    g."graduationRemarks" AS graduation_remarks,
    g."retentionExpiresAt" AS retention_expires_at,
    g."updatedAt" AS updated_at,
    g."journeyStart" AS journey_start,
    g."journeyEnd" AS journey_end,
    g."journeyStartAcademicYear" AS journey_start_academic_year,
    g."journeyStartSemester" AS journey_start_semester,
    g."journeyEndSemester" AS journey_end_semester,
    g."entryAcademicYear" AS entry_academic_year,
    g."entrySemester" AS entry_semester,
    latest_application.contact_number AS latest_application_contact_number,
    COALESCE(latest_application.application_contact_numbers, ARRAY[]::text[]) AS application_contact_numbers
  FROM "grantees" g
  JOIN "users" u ON u."id" = g."userId"
  LEFT JOIN "kk_profiles" kp ON kp."id" = u."kkProfileId"
  LEFT JOIN LATERAL (
    SELECT
      (
        SELECT NULLIF(BTRIM(sa."contactNumber"), '')
        FROM "skeap_applications" sa
        WHERE sa."userId" = u."id"
        ORDER BY sa."submittedAt" DESC, sa."id" DESC
        LIMIT 1
      ) AS contact_number,
      ARRAY(
        SELECT DISTINCT BTRIM(sa."contactNumber")
        FROM "skeap_applications" sa
        WHERE sa."userId" = u."id"
          AND NULLIF(BTRIM(sa."contactNumber"), '') IS NOT NULL
      ) AS application_contact_numbers
  ) latest_application ON TRUE
  WHERE g."status" IN ('ACTIVE', 'PROBATIONARY')
),
journey_parts AS (
  SELECT
    b.*,
    start_point[1] AS start_track,
    NULLIF(start_point[2], '')::integer AS start_year_number,
    end_point[1] AS end_track,
    NULLIF(end_point[2], '')::integer AS end_year_number,
    start_academic_year[1] AS journey_start_year_start,
    start_academic_year[2] AS journey_start_year_end,
    entry_academic_year_match[1] AS entry_year_start,
    entry_academic_year_match[2] AS entry_year_end,
    CASE
      WHEN LOWER(COALESCE(start_academic_term[1], '')) IN ('second', '2nd') THEN 2
      WHEN LOWER(COALESCE(start_academic_term[1], '')) IN ('first', '1st') THEN 1
      ELSE NULL
    END AS parsed_start_term,
    CASE
      WHEN LOWER(COALESCE(entry_academic_term[1], '')) IN ('second', '2nd') THEN 2
      WHEN LOWER(COALESCE(entry_academic_term[1], '')) IN ('first', '1st') THEN 1
      ELSE NULL
    END AS parsed_entry_term
  FROM base b
  CROSS JOIN LATERAL (
    SELECT
      regexp_match(b.journey_start, '^(grade|college)-([0-9]+)$') AS start_point,
      regexp_match(b.journey_end, '^(grade|college)-([0-9]+)$') AS end_point,
      regexp_match(b.journey_start_academic_year, '^([0-9]{4})-([0-9]{4})$') AS start_academic_year,
      regexp_match(b.entry_academic_year, '^([0-9]{4})-([0-9]{4})$') AS entry_academic_year_match,
      regexp_match(b.journey_start_academic_year || ' ' ||
        CASE b.journey_start_semester WHEN 1 THEN 'First Semester' WHEN 2 THEN 'Second Semester' ELSE '' END,
        '^[0-9]{4}-[0-9]{4}[[:space:]]+(First|1st|Second|2nd)[[:space:]]+Semester$') AS start_academic_term,
      regexp_match(b.entry_academic_year || ' ' || COALESCE(b.entry_semester, ''),
        '^[0-9]{4}-[0-9]{4}[[:space:]]+(First|1st|Second|2nd)[[:space:]]+Semester$') AS entry_academic_term
  ) parsed
),
journey_ranges AS (
  SELECT
    p.*,
    CASE
      WHEN p.start_track = 'grade' THEN p.start_year_number
      WHEN p.start_track = 'college' THEN 12 + p.start_year_number
      ELSE NULL
    END AS start_stage,
    CASE
      WHEN p.end_track = 'college' THEN 12 + p.end_year_number
      ELSE NULL
    END AS end_stage,
    CASE WHEN p.journey_start_semester IN (1, 2) THEN p.journey_start_semester ELSE 1 END AS start_semester_number,
    CASE WHEN p.journey_end_semester IN (1, 2) THEN p.journey_end_semester ELSE 2 END AS end_semester_number,
    (
      (p.start_track = 'grade' AND p.start_year_number BETWEEN 7 AND 12)
      OR (p.start_track = 'college' AND p.start_year_number BETWEEN 1 AND 5)
    ) AND p.end_track = 'college'
      AND p.end_year_number BETWEEN 1 AND 5
      AND (p.start_track = 'grade' OR p.start_year_number <= p.end_year_number)
      AS valid_journey_range
  FROM journey_parts p
),
journey_orders AS (
  SELECT
    r.*,
    CASE
      WHEN r.journey_start_year_start ~ '^[0-9]{4}$'
        AND r.journey_start_year_end ~ '^[0-9]{4}$'
        AND r.journey_start_year_end::integer = r.journey_start_year_start::integer + 1
        AND r.journey_start_semester IN (1, 2)
      THEN r.journey_start_year_start::integer * 2 + CASE WHEN r.journey_start_semester = 2 THEN 1 ELSE 0 END
      ELSE NULL
    END AS configured_start_order,
    CASE
      WHEN r.entry_year_start ~ '^[0-9]{4}$'
        AND r.entry_year_end ~ '^[0-9]{4}$'
        AND r.entry_year_end::integer = r.entry_year_start::integer + 1
        AND r.parsed_entry_term IS NOT NULL
      THEN r.entry_year_start::integer * 2 + CASE WHEN r.parsed_entry_term = 2 THEN 1 ELSE 0 END
      ELSE NULL
    END AS entry_term_order
  FROM journey_ranges r
),
journey_bounds AS (
  SELECT
    o.*,
    COALESCE(o.configured_start_order, o.entry_term_order) AS start_order,
    CASE
      WHEN o.configured_start_order IS NOT NULL THEN o.start_semester_number
      WHEN COALESCE(o.configured_start_order, o.entry_term_order) % 2 = 1 THEN 2
      ELSE 1
    END AS journey_starting_semester,
    CASE
      WHEN o.start_track = 'college' THEN o.start_year_number
      WHEN o.start_track = 'grade' AND o.start_year_number >= 11 THEN o.start_year_number - 10
      WHEN o.year_level ~* '\m(Incoming Freshman|First Year)\M' THEN 1
      WHEN o.year_level ~* '\mSecond Year\M' THEN 2
      WHEN o.year_level ~* '\mThird Year\M' THEN 3
      WHEN o.year_level ~* '\mFourth Year\M' THEN 4
      WHEN o.year_level ~* '\mFifth Year\M' THEN 5
      WHEN o.year_level ~* '\mSixth Year\M' THEN 6
      WHEN o.year_level ~* '\mGrade[[:space:]]*11\M' THEN 1
      WHEN o.year_level ~* '\mGrade[[:space:]]*12\M' THEN 2
      WHEN (regexp_match(o.year_level, '\m([1-6])(?:st|nd|rd|th)?[[:space:]]+Year\M', 'i'))[1] IS NOT NULL
        THEN ((regexp_match(o.year_level, '\m([1-6])(?:st|nd|rd|th)?[[:space:]]+Year\M', 'i'))[1])::integer
      ELSE 1
    END AS journey_start_year_number
  FROM journey_orders o
),
journey_bounds_with_count AS (
  SELECT
    bounds.*,
    CASE
      WHEN bounds.valid_journey_range
      THEN GREATEST(
        0,
        ((bounds.end_stage - bounds.start_stage + 1) * 2)
          - bounds.journey_starting_semester
          + bounds.end_semester_number
          - 1
      )
      ELSE 0
    END AS node_count
  FROM journey_bounds bounds
),
submission_terms AS (
  SELECT
    s."granteeId" AS grantee_id,
    s."id" AS submission_id,
    s."status"::text AS submission_status,
    s."submittedAt" AS submitted_at,
    CASE
      WHEN term_match[2]::integer = term_match[1]::integer + 1
      THEN term_match[1]::integer * 2 +
        CASE WHEN LOWER(term_match[3]) IN ('second', '2nd') THEN 1 ELSE 0 END
      ELSE NULL
    END AS term_order
  FROM "submissions" s
  JOIN base b ON b.grantee_id = s."granteeId"
  CROSS JOIN LATERAL (
    SELECT regexp_match(
      BTRIM(s."semester"),
      '^([0-9]{4})-([0-9]{4})[[:space:]]+(First|1st|Second|2nd)[[:space:]]+Semester$',
      'i'
    ) AS term_match
  ) parsed
),
ranked_submissions AS (
  SELECT
    submission_terms.*,
    ROW_NUMBER() OVER (
      PARTITION BY grantee_id, term_order
      ORDER BY submitted_at DESC, submission_id DESC
    ) AS submission_rank
  FROM submission_terms
  WHERE term_order IS NOT NULL
),
journey_grid AS (
  SELECT
    b.*,
    generated.node_index,
    b.start_order + generated.node_index AS term_order
  FROM journey_bounds_with_count b
  CROSS JOIN LATERAL generate_series(0, b.node_count - 1) AS generated(node_index)
  WHERE b.valid_journey_range
    AND b.start_order IS NOT NULL
),
journey_nodes_with_previous AS (
  SELECT
    grid.*,
    latest.submission_status,
    LAG(latest.submission_status) OVER (
      PARTITION BY grid.grantee_id
      ORDER BY grid.node_index
    ) AS previous_submission_status
  FROM journey_grid grid
  LEFT JOIN ranked_submissions latest
    ON latest.grantee_id = grid.grantee_id
    AND latest.term_order = grid.term_order
    AND latest.submission_rank = 1
),
journey_nodes AS (
  SELECT
    node.*,
    CASE node.submission_status
      WHEN 'APPROVED' THEN 'VALIDATED'
      WHEN 'PENDING' THEN 'PENDING'
      WHEN 'PRE_QUALIFIED' THEN 'UNDER_REVIEW'
      WHEN 'AWAITING_PHYSICAL_CTC' THEN 'UNDER_REVIEW'
      WHEN 'RETURNED_FOR_EDIT' THEN 'RETURNED'
      WHEN 'REJECTED' THEN 'RETURNED'
      ELSE CASE
        WHEN node.node_index = 0 OR node.previous_submission_status = 'APPROVED' THEN 'CURRENT'
        ELSE 'LOCKED'
      END
    END AS node_status
  FROM journey_nodes_with_previous node
),
journey_summaries AS (
  SELECT
    node.grantee_id,
    JSONB_AGG(
      JSONB_BUILD_OBJECT(
        'index', node.node_index,
        'semester', (node.term_order / 2)::text || '-' || ((node.term_order / 2) + 1)::text ||
          CASE WHEN node.term_order % 2 = 0 THEN ' First Semester' ELSE ' Second Semester' END,
        'yearNumber', node.journey_start_year_number +
          ((node.node_index + node.journey_starting_semester - 1) / 2),
        'semesterNumber', CASE WHEN node.term_order % 2 = 0 THEN 1 ELSE 2 END,
        'academicTermCaption', (node.term_order / 2)::text || '-' || ((node.term_order / 2) + 1)::text ||
          ' · ' || CASE WHEN node.term_order % 2 = 0 THEN '1st' ELSE '2nd' END || ' Sem',
        'status', node.node_status
      )
      ORDER BY node.node_index
    ) AS journey_nodes,
    COALESCE(
      JSONB_AGG(node.node_index ORDER BY node.node_index)
        FILTER (WHERE node.node_status = 'VALIDATED'),
      '[]'::jsonb
    ) AS validated_journey_semester_indexes,
    COALESCE(
      MIN(node.node_index) FILTER (
        WHERE node.node_status IN ('CURRENT', 'PENDING', 'UNDER_REVIEW', 'RETURNED')
      ),
      COUNT(*)::integer
    ) AS current_journey_semester_index,
    MIN(node.term_order) FILTER (
      WHERE node.node_status IN ('CURRENT', 'PENDING', 'UNDER_REVIEW', 'RETURNED')
    ) AS current_step_order,
    MAX(node.term_order) AS final_term_order,
    COUNT(*) FILTER (WHERE node.node_status = 'VALIDATED')::integer AS validated_count,
    COUNT(*)::integer AS generated_node_count
  FROM journey_nodes node
  GROUP BY node.grantee_id
),
journey_submission_data AS (
  SELECT
    s."granteeId" AS grantee_id,
    JSONB_AGG(
      JSONB_BUILD_OBJECT(
        'semester', s."semester",
        'status', s."status"::text,
        'submittedAt', s."submittedAt",
        'reviewedAt', s."reviewedAt"
      )
      ORDER BY s."submittedAt" DESC
    ) AS academic_journey_submissions
  FROM "submissions" s
  JOIN base b ON b.grantee_id = s."granteeId"
  GROUP BY s."granteeId"
),
manila_term AS (
  SELECT
    CASE
      WHEN EXTRACT(MONTH FROM timezone('Asia/Manila', CURRENT_TIMESTAMP)) BETWEEN 6 AND 10
        THEN EXTRACT(YEAR FROM timezone('Asia/Manila', CURRENT_TIMESTAMP))::integer * 2
      WHEN EXTRACT(MONTH FROM timezone('Asia/Manila', CURRENT_TIMESTAMP)) >= 11
        THEN EXTRACT(YEAR FROM timezone('Asia/Manila', CURRENT_TIMESTAMP))::integer * 2 + 1
      ELSE (EXTRACT(YEAR FROM timezone('Asia/Manila', CURRENT_TIMESTAMP))::integer - 1) * 2 + 1
    END AS current_term_order
)
SELECT
  b.grantee_id,
  b.user_id,
  b.full_name,
  b.user_full_name,
  b.email,
  b.school,
  b.year_level,
  b.status,
  COALESCE(NULLIF(BTRIM(b.phone_number), ''), b.latest_application_contact_number) AS contact_number,
  b.enrolled_at,
  b.graduated_at,
  b.graduation_ready_at,
  b.exit_clearance_status,
  b.has_clearance_submitted,
  b.exit_clearance_url,
  b.exit_clearance_file_name,
  b.exit_clearance_submitted_at,
  b.graduation_remarks,
  b.retention_expires_at,
  b.updated_at,
  b.profile_first_name,
  b.profile_middle_name,
  b.profile_last_name,
  b.profile_full_name,
  b.phone_number,
  b.application_contact_numbers,
  COALESCE(summary.current_journey_semester_index, 0) AS current_journey_semester_index,
  COALESCE(summary.validated_journey_semester_indexes, '[]'::jsonb) AS validated_journey_semester_indexes,
  COALESCE(summary.journey_nodes, '[]'::jsonb) AS journey_nodes,
  COALESCE(submission_data.academic_journey_submissions, '[]'::jsonb) AS journey_submissions,
  COALESCE(summary.generated_node_count, bounds.node_count) AS journey_node_count,
  (
    NULLIF(BTRIM(b.journey_start), '') IS NOT NULL
    AND NULLIF(BTRIM(b.journey_end), '') IS NOT NULL
    AND NULLIF(BTRIM(b.journey_start_academic_year), '') IS NOT NULL
    AND b.journey_start_semester IN (1, 2)
    AND b.journey_end_semester IN (1, 2)
  ) AS journey_configured,
  (
    b.graduation_ready_at IS NOT NULL
    OR (
      COALESCE(summary.generated_node_count, 0) > 0
      AND summary.validated_count >= summary.generated_node_count
    )
  ) AS is_ready_for_graduation,
  (
    b.exit_clearance_status <> 'CLEARED'
    AND bounds.valid_journey_range
    AND summary.final_term_order IS NOT NULL
    AND (
      summary.current_step_order = summary.final_term_order
      OR summary.final_term_order = manila_term.current_term_order
      OR (
        b.status = 'ACTIVE'
        AND summary.final_term_order < manila_term.current_term_order
      )
    )
  ) AS is_due_for_graduation,
  b.journey_start,
  b.journey_end,
  b.journey_start_academic_year,
  b.journey_start_semester,
  b.journey_end_semester,
  b.entry_academic_year,
  b.entry_semester,
  summary.current_step_order,
  summary.final_term_order
FROM base b
JOIN journey_bounds_with_count bounds ON bounds.grantee_id = b.grantee_id
LEFT JOIN journey_summaries summary ON summary.grantee_id = b.grantee_id
LEFT JOIN journey_submission_data submission_data ON submission_data.grantee_id = b.grantee_id
CROSS JOIN manila_term;

CREATE UNIQUE INDEX IF NOT EXISTS idx_active_grantees_mv_id
  ON active_grantees_mv (grantee_id);

CREATE INDEX IF NOT EXISTS idx_active_grantees_mv_due_grad
  ON active_grantees_mv (is_due_for_graduation);

CREATE INDEX IF NOT EXISTS idx_active_grantees_mv_clearance
  ON active_grantees_mv (has_clearance_submitted);

CREATE INDEX IF NOT EXISTS idx_active_grantees_mv_enrolled
  ON active_grantees_mv (enrolled_at DESC);

REVOKE ALL ON active_grantees_mv FROM PUBLIC;
