-- PlanBoard Supabase PostgreSQL Schema
-- Run this file first in the Supabase SQL Editor, followed by functions.sql and policies.sql.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Profiles (extends Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT profiles_username_format CHECK (
    char_length(username) >= 3
    AND char_length(username) <= 30
    AND username ~ '^[a-zA-Z0-9_]+$'
  ),
  CONSTRAINT profiles_full_name_length CHECK (
    char_length(trim(full_name)) >= 1
    AND char_length(full_name) <= 100
  )
);

-- 2. Projects
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_date DATE,
  deadline DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT projects_name_length CHECK (
    char_length(trim(name)) >= 2
    AND char_length(name) <= 120
  ),
  CONSTRAINT projects_status_valid CHECK (
    status IN ('active', 'completed', 'archived')
  ),
  CONSTRAINT projects_dates_valid CHECK (
    deadline IS NULL OR start_date IS NULL OR deadline >= start_date
  )
);

-- 3. Project Members & Invitations
CREATE TABLE IF NOT EXISTS public.project_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  invitation_status TEXT NOT NULL DEFAULT 'pending',
  invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT project_members_unique UNIQUE (project_id, user_id),
  CONSTRAINT project_members_role_valid CHECK (
    role IN ('owner', 'admin', 'member')
  ),
  CONSTRAINT project_members_invitation_valid CHECK (
    invitation_status IN ('pending', 'accepted', 'rejected')
  )
);

-- 4. Tasks
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'todo',
  start_date DATE,
  due_date DATE,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tasks_title_length CHECK (
    char_length(trim(title)) >= 1
    AND char_length(title) <= 200
  ),
  CONSTRAINT tasks_priority_valid CHECK (
    priority IN ('low', 'medium', 'high', 'urgent')
  ),
  CONSTRAINT tasks_status_valid CHECK (
    status IN ('todo', 'in_progress', 'done')
  ),
  CONSTRAINT tasks_dates_valid CHECK (
    due_date IS NULL OR start_date IS NULL OR due_date >= start_date
  ),
  CONSTRAINT tasks_position_non_negative CHECK (position >= 0)
);

-- 5. Task Comments
CREATE TABLE IF NOT EXISTS public.task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT task_comments_content_length CHECK (
    char_length(trim(content)) >= 1
    AND char_length(content) <= 2000
  )
);

-- 6. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_type_valid CHECK (
    type IN (
      'project_invite',
      'project_added',
      'invite_accepted',
      'invite_rejected',
      'task_assigned',
      'task_reassigned',
      'task_comment',
      'task_deadline'
    )
  )
);

-- Indexes for query performance
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON public.profiles (lower(username));
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_projects_owner_id ON public.projects (owner_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects (status);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id ON public.project_members (project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON public.project_members (user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_status ON public.project_members (user_id, invitation_status);
CREATE INDEX IF NOT EXISTS idx_tasks_project_status_pos ON public.tasks (project_id, status, position);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to ON public.tasks (assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON public.tasks (due_date);
CREATE INDEX IF NOT EXISTS idx_task_comments_task_id ON public.task_comments (task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON public.notifications (user_id, is_read, created_at DESC);

-- Storage bucket for user profile avatars
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;
