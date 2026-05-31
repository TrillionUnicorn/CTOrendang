// Google OAuth Callback
// GET /auth/callback/google

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { google } from '$lib/server/oauth';
import { lucia } from '$lib/server/auth';
import { prisma } from '$lib/server/db';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const storedState = cookies.get('oauth_state');
	const codeVerifier = cookies.get('oauth_code_verifier');

	// Verify state
	if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
		throw redirect(302, '/login?error=invalid_state');
	}

	try {
		// Exchange code for tokens
		const tokens = await google.validateAuthorizationCode(code, codeVerifier);
		const accessToken = tokens.accessToken();
		const refreshToken = tokens.refreshToken();
		const accessTokenExpiresAt = tokens.accessTokenExpiresAt();
		
		// Get user info from Google
		const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		});

		const googleUser = await response.json();

		// Check if user exists
		let user = await prisma.user.findUnique({
			where: { email: googleUser.email }
		});

		if (!user) {
			// Create new user
			user = await prisma.user.create({
				data: {
					email: googleUser.email,
					name: googleUser.name,
					emailVerified: true,
					role: 'USER',
					profile: {
						create: {
							avatarUrl: googleUser.picture
						}
					}
				}
			});
		}

		// Store OAuth account
		await prisma.oAuthAccount.upsert({
			where: {
				provider_providerUserId: {
					provider: 'google',
					providerUserId: googleUser.id
				}
			},
			create: {
				userId: user.id,
				provider: 'google',
				providerUserId: googleUser.id,
				accessToken,
				refreshToken,
				expiresAt: accessTokenExpiresAt
			},
			update: {
				accessToken,
				refreshToken,
				expiresAt: accessTokenExpiresAt
			}
		});

		// Create session
		const session = await lucia.createSession(user.id, {});
		const sessionCookie = lucia.createSessionCookie(session.id);

		cookies.set(sessionCookie.name, sessionCookie.value, {
			path: '.',
			...sessionCookie.attributes
		});

		// Clear OAuth state
		cookies.delete('oauth_state', { path: '/' });
		cookies.delete('oauth_code_verifier', { path: '/' });

		throw redirect(302, '/dashboard');
	} catch (error) {
		console.error('Google OAuth error:', error);
		throw redirect(302, '/login?error=oauth_failed');
	}
};
