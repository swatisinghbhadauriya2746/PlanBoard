-- PlanBoard Row Level Security (RLS) Policies
-- Run this file after schema.sql and functions.sql.

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS "Profiles readable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles readable by authenticated users"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

-- PROJECTS
DROP POLICY IF EXISTS "Members and invitees can view projects" ON public.projects;
CREATE POLICY "Members and invitees can view projects"
  ON public.projects FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = projects.id
        AND pm.user_id = auth.uid()
        AND pm.invitation_status IN ('accepted', 'pending')
    )
  );

DROP POLICY IF EXISTS "Authenticated users can create projects" ON public.projects;
CREATE POLICY "Authenticated users can create projects"
  ON public.projects FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners and admins can update projects" ON public.projects;
CREATE POLICY "Owners and admins can update projects"
  ON public.projects FOR UPDATE
  TO authenticated
  USING (public.has_project_role(id, auth.uid(), ARRAY['owner', 'admin']))
  WITH CHECK (public.has_project_role(id, auth.uid(), ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS "Only project owners can delete projects" ON public.projects;
CREATE POLICY "Only project owners can delete projects"
  ON public.projects FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

-- PROJECT MEMBERS
DROP POLICY IF EXISTS "Members can view project roster and own invitations" ON public.project_members;
CREATE POLICY "Members can view project roster and own invitations"
  ON public.project_members FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_project_member(project_id, auth.uid())
  );

DROP POLICY IF EXISTS "Owners and admins can invite members" ON public.project_members;
CREATE POLICY "Owners and admins can invite members"
  ON public.project_members FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_project_role(project_id, auth.uid(), ARRAY['owner', 'admin'])
    OR (
      user_id = auth.uid()
      AND role = 'owner'
      AND EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Invitees can respond or admins can update roles" ON public.project_members;
CREATE POLICY "Invitees can respond or admins can update roles"
  ON public.project_members FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_project_role(project_id, auth.uid(), ARRAY['owner', 'admin'])
  );

DROP POLICY IF EXISTS "Owners/admins can remove members or users can leave" ON public.project_members;
CREATE POLICY "Owners/admins can remove members or users can leave"
  ON public.project_members FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_project_role(project_id, auth.uid(), ARRAY['owner', 'admin'])
  );

-- TASKS
DROP POLICY IF EXISTS "Accepted project members can view tasks" ON public.tasks;
CREATE POLICY "Accepted project members can view tasks"
  ON public.tasks FOR SELECT
  TO authenticated
  USING (public.is_project_member(project_id, auth.uid()));

DROP POLICY IF EXISTS "Accepted project members can create tasks" ON public.tasks;
CREATE POLICY "Accepted project members can create tasks"
  ON public.tasks FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND public.is_project_member(project_id, auth.uid())
  );

DROP POLICY IF EXISTS "Accepted project members can update tasks" ON public.tasks;
CREATE POLICY "Accepted project members can update tasks"
  ON public.tasks FOR UPDATE
  TO authenticated
  USING (public.is_project_member(project_id, auth.uid()))
  WITH CHECK (public.is_project_member(project_id, auth.uid()));

DROP POLICY IF EXISTS "Task creators, owners, and admins can delete tasks" ON public.tasks;
CREATE POLICY "Task creators, owners, and admins can delete tasks"
  ON public.tasks FOR DELETE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR public.has_project_role(project_id, auth.uid(), ARRAY['owner', 'admin'])
  );

-- TASK COMMENTS
DROP POLICY IF EXISTS "Accepted project members can view comments" ON public.task_comments;
CREATE POLICY "Accepted project members can view comments"
  ON public.task_comments FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_comments.task_id
        AND public.is_project_member(t.project_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Accepted project members can add comments" ON public.task_comments;
CREATE POLICY "Accepted project members can add comments"
  ON public.task_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_comments.task_id
        AND public.is_project_member(t.project_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Authors can update own comments" ON public.task_comments;
CREATE POLICY "Authors can update own comments"
  ON public.task_comments FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Authors or project owners/admins can delete comments" ON public.task_comments;
CREATE POLICY "Authors or project owners/admins can delete comments"
  ON public.task_comments FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_comments.task_id
        AND public.has_project_role(t.project_id, auth.uid(), ARRAY['owner', 'admin'])
    )
  );

-- NOTIFICATIONS
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete own notifications" ON public.notifications;
CREATE POLICY "Users can delete own notifications"
  ON public.notifications FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- STORAGE POLICIES (avatars bucket)
DROP POLICY IF EXISTS "Avatar images are publicly accessible" ON storage.objects;
CREATE POLICY "Avatar images are publicly accessible"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Authenticated users can upload own avatar" ON storage.objects;
CREATE POLICY "Authenticated users can upload own avatar"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "Authenticated users can update own avatar" ON storage.objects;
CREATE POLICY "Authenticated users can update own avatar"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "Authenticated users can delete own avatar" ON storage.objects;
CREATE POLICY "Authenticated users can delete own avatar"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );
