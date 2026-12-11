import { useEffect } from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getSession } from "./api/session";

import type { Session } from "./api/session/types";

import Navbar from "./Navbar";
import SourcesIndex from "./pages/Settings/source/SourcesIndex";
import SourceDetails from "./pages/Settings/source/SourceDetails";
import UsersIndex from "./pages/Settings/user/UsersIndex";
import UserProfile from "./pages/Settings/user/UserProfile";
import TeamsIndex from "./pages/Settings/team/TeamsIndex";
import TeamDetails from "./pages/Settings/team/TeamDetails";
import TagsIndex from "./pages/Settings/tag/TagsIndex";
import CredentialsIndex from "./pages/Settings/Credentials/CredentialsIndex";
import ConnectionsIndex from "./pages/Settings/Connections/ConnectionsIndex";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";
import Incidents from "./pages/incidents";
import Incident from "./pages/incidents/Incident";
import Reports from "./pages/Reports";
import Report from "./pages/Reports/Report";
import NewIncident from "./pages/incidents/NewIncident";
import FetchIndicator from "./components/FetchIndicator";
import { useMeasuredHeight } from "./hooks/useMeasuredHeight";
import Settings from "./pages/Settings";
import Kpis from "./pages/Settings/Kpis";
import Dashboard from "./pages/Dashboard";
import Timeline from "./pages/Timeline";
import { useQueryClient } from "@tanstack/react-query";
import AllReportsList from "./pages/Reports/AllReportsList";
import Style from "./pages/Style";

const RerouteToLogin = () => {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const searchParam = new URLSearchParams([
      ["to", location.pathname + location.search],
    ]);
    navigate({ pathname: "/login", search: searchParam.toString() });
  }, []);
  return <>Rerouting to login...</>;
};
// routes accessible for logged out users
const PublicRoutes = () => {
  return (
    <Routes>
      <Route path='/login' element={<Login />} />
      <Route path='/*' element={<RerouteToLogin />} />
    </Routes>
  );
};

const defaultRoute = "/alerts";

interface IPrivateRouteProps {
  sessionData: Session | undefined;
}

// routes accessible to logged in users
const PrivateRoutes = ({ sessionData }: IPrivateRouteProps) => {
  return (
    <Routes>
      <Route path='/login' element={<Navigate to={defaultRoute} />} />
      {/* <Route path='*' element={<Navigate replace to='login' />} /> */}

      <Route index element={<Navigate to={defaultRoute} />} />
      <Route
        path='/alerts'
        element={
          <Reports><AllReportsList alerts={true} key='alerts' /></Reports>
        }
      >
        <Route path=':id' element={<Report />}></Route>
      </Route>

      <Route
        path='/mediaposts'
        element={
          <Reports><AllReportsList alerts={false} key='mediaposts' /></Reports>
        }
      >
        <Route path=':id' element={<Report />}></Route>
      </Route>

      <Route path='/dashboard' element={<Dashboard />} />
      <Route path='/timeline' element={<Timeline />} />
      <Route path='/incidents' element={<Incidents />} />
      <Route path='/incidents/:id' element={<Incident />} />
      <Route path='/incidents/new' element={<NewIncident />} />
      <Route path='/settings' element={<Settings />}>
        {sessionData?.kpiAccess?.canView && <Route path='kpis' element={<Kpis accessKey={JSON.stringify([sessionData._id, sessionData.kpiAccess])} />} />}
        <Route path='sources' element={<SourcesIndex />} />
        <Route path='source/:id' element={<SourceDetails />} />
        <Route path='tags' element={<TagsIndex />} />
        <Route
          path='user/:id'
          element={<UserProfile session={sessionData} />}
        />
        { (sessionData?.role === "admin" || sessionData?.role === "team_lead" ) &&
          <>
            <Route path='users' element={<UsersIndex session={sessionData} />} />
            <Route path='connections' element={<ConnectionsIndex />} />
            <Route path='credentials' element={<CredentialsIndex />} />
          </>
        }
        {(sessionData?.role === "admin" || sessionData?.role === "team_lead" || sessionData?.isTeamLead) && (
          <>
          <Route path='teams' element={<TeamsIndex session={sessionData} />} />
          <Route path='team/:id' element={<TeamDetails session={sessionData} />} />
        </>
)}
      </Route>
      { sessionData?.role === "admin"
        && (process.env.ENVIRONMENT === "development" || process.env.NODE_ENV === "development")
        && <Route path='/style' element={<Style />} />
      }
      <Route path='/*' element={<NotFound />} />
    </Routes>
  );
};

const AppRouter = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // Published as `--main-view-h` so DataTable can cap its card to the visible page.
  const { ref: mainRef, height: mainHeight } = useMeasuredHeight<HTMLElement>();

  const sessionQuery = useQuery(["session"], getSession, {
    retry: false,
    staleTime: 10000,
    onError: () => {},
  });

  const { data: userData, isSuccess, isError, status } = sessionQuery;
  const isLoggedIn = isSuccess && !!userData;
  const hydrating = status === "loading";

  // Logged in but sitting on /login -> send to the app.
  useEffect(() => {
    if (isLoggedIn && location.pathname === "/login") {
      navigate(defaultRoute);
    }
  }, [isLoggedIn, location.pathname, navigate]);

  // Not authenticated -> bounce to login, preserving where we were headed.
  useEffect(() => {
    if (isError && location.pathname !== "/login") {
      const searchParam = new URLSearchParams([
        ["to", location.pathname + location.search],
      ]);
      navigate(
        { pathname: "/login", search: searchParam.toString() },
        { replace: true }
      );
    }
  }, [isError, location.pathname, location.search, navigate]);

  return (
    <div className='flex flex-col h-[100svh]'>
      <Navbar isAuthenticated={isLoggedIn} session={userData} />
      <FetchIndicator className='sticky top-0 z-20' />
      <main
        id='main_view'
        ref={mainRef}
        style={mainHeight ? { ["--main-view-h" as any]: `${mainHeight}px` } : undefined}
        className='h-full overflow-y-auto flex-1 [scrollbar-gutter:stable]'
      >
        {hydrating ? null : isLoggedIn ? (
          <PrivateRoutes
            sessionData={userData}
          />
        ) : (
          <PublicRoutes />
        )}
      </main>
    </div>
  );
};

export default AppRouter;
