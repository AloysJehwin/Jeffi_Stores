-- controller-service: foreign-keys. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: admin_agent_actions admin_agent_actions_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_agent_actions
    ADD CONSTRAINT admin_agent_actions_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON DELETE CASCADE;



--
-- Name: admin_agent_actions admin_agent_actions_decided_by_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_agent_actions
    ADD CONSTRAINT admin_agent_actions_decided_by_admin_id_fkey FOREIGN KEY (decided_by_admin_id) REFERENCES public.admins(id) ON DELETE SET NULL;



--
-- Name: admin_agent_actions admin_agent_actions_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_agent_actions
    ADD CONSTRAINT admin_agent_actions_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.admin_agent_messages(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_current_version_id_fkey FOREIGN KEY (current_version_id) REFERENCES public.workflow_versions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.workflow_versions ADD CONSTRAINT workflow_versions_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.workflow_versions(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.workflow_steps ADD CONSTRAINT workflow_steps_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.workflow_runs(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.workflow_versions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.workflow_executions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_execution_id_fkey FOREIGN KEY (execution_id) REFERENCES public.workflow_executions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_parent_run_id_fkey FOREIGN KEY (parent_run_id) REFERENCES public.workflow_runs(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.workflow_run_logs ADD CONSTRAINT workflow_run_logs_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.workflow_runs(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_run_data ADD CONSTRAINT workflow_run_data_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.workflow_runs(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_static_data ADD CONSTRAINT workflow_static_data_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;

-- WP1.3: event inbox
ALTER TABLE ONLY public.workflow_events ADD CONSTRAINT workflow_events_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.workflow_runs(id) ON DELETE SET NULL;

-- WP2.4: callable and error workflows
ALTER TABLE ONLY public.workflow_settings ADD CONSTRAINT workflow_settings_error_workflow_id_fkey FOREIGN KEY (error_workflow_id) REFERENCES public.workflows(id) ON DELETE SET NULL;

-- WP2.3: triggers and webhooks
ALTER TABLE ONLY public.workflow_schedules ADD CONSTRAINT workflow_schedules_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;

-- WP2.1: parallel branches and Merge
ALTER TABLE ONLY public.workflow_run_branches ADD CONSTRAINT workflow_run_branches_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.workflow_runs(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.workflow_run_branches ADD CONSTRAINT workflow_run_branches_parent_fkey FOREIGN KEY (parent_branch_id) REFERENCES public.workflow_run_branches(id) ON DELETE CASCADE;

-- WP4.2: workflow insights
ALTER TABLE ONLY public.workflow_stats_daily ADD CONSTRAINT workflow_stats_daily_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;
