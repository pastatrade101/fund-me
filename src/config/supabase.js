const { createClient } = require("@supabase/supabase-js");

const env = require("./env");

const sharedOptions = {
    auth: {
        persistSession: false,
        autoRefreshToken: false
    }
};

const adminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, sharedOptions);
const anonClient = createClient(env.supabaseUrl, env.supabaseAnonKey, sharedOptions);

async function getAuthUser(accessToken) {
    const { data, error } = await adminClient.auth.getUser(accessToken);

    if (error || !data?.user) {
        return null;
    }

    return data.user;
}

module.exports = {
    adminClient,
    anonClient,
    getAuthUser
};
